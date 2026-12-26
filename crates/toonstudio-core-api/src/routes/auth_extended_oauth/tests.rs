#![forbid(unsafe_code)]

use std::collections::{BTreeSet, HashMap};
use std::sync::{Mutex, OnceLock};

use bytes::Bytes;
use serde_json::{json, Value};

use super::jwks::GOOGLE_JWKS_URL;
use super::providers::OAuthEnv;
use super::{oauth_demo_with_env, oauth_exchange, oauth_google_id_token_with_env};
use crate::aes_gcm::{encrypt_session_cookie_token, sign_session_jwt, VerifiedSession};
use crate::config::ServerConfig;
use crate::crypto::{base64_encode, base64url_encode, sha256};
use crate::http_types::{parse_request_target, HttpMethod, HttpRequest, HttpResponse, ResponseBody};
use crate::outbound_http::{OutboundError, OutboundHttpClient, OutboundRequest, OutboundResponse};
use crate::routes::auth_extended::AuthExtendedState;
use crate::routes::education::rsa_bigint::BigUint;
use crate::routes::education::rsa_rs256::{
    parse_rsa_private_key_pem, rs256_sign, rsa_public_jwk, RsaPrivateKey,
};
use crate::security_middleware::{session_cookie_name, RequestContext};
use crate::storage::{CoreStorage, InMemoryStorage};
use crate::storage_types::UserRecord;

pub(super) const NOW_MS: u64 = 1_798_000_000_000;
pub(super) const GOOGLE_CID: &str = "123456.apps.googleusercontent.com";
pub(super) const APPLE_SERVICE_ID: &str = "cloud.toonstudio.web";
pub(super) const APPLE_TEAM_ID: &str = "AB12CD34EF";
pub(super) const APPLE_KEY_ID: &str = "XY98ZW76VU";
pub(super) const P256_TEST_SCALAR: [u8; 32] = [0x37; 32];

fn der_tlv(tag: u8, body: &[u8]) -> Vec<u8> {
    let mut out = vec![tag];
    if body.len() < 0x80 {
        out.push(body.len() as u8);
    } else if body.len() <= 0xff {
        out.push(0x81);
        out.push(body.len() as u8);
    } else {
        out.push(0x82);
        out.push((body.len() >> 8) as u8);
        out.push((body.len() & 0xff) as u8);
    }
    out.extend_from_slice(body);
    out
}

fn der_uint(v: &BigUint) -> Vec<u8> {
    let bytes = v.to_be_bytes_min();
    let mut b = Vec::with_capacity(bytes.len() + 1);
    if (bytes[0] & 0x80) != 0 {
        b.push(0x00);
    }
    b.extend_from_slice(&bytes);
    der_tlv(0x02, &b)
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

pub(super) fn test_rsa_key() -> &'static (RsaPrivateKey, Value) {
    static PAIR: OnceLock<(RsaPrivateKey, Value)> = OnceLock::new();
    PAIR.get_or_init(|| {
        let mut p = make_prime(b"lti-test-platform-p", 2);
        let mut q = make_prime(b"lti-test-platform-q", 352);
        if p < q {
            std::mem::swap(&mut p, &mut q);
        }
        let one = BigUint::one();
        let e = BigUint::from_u64(65_537);
        let n = p.mul(&q);
        let (pm1, qm1) = (p.sub(&one), q.sub(&one));
        let d = e.mod_inv(&pm1.mul(&qm1));
        let (dp, dq, qinv) = (d.rem(&pm1), d.rem(&qm1), q.mod_inv(&p));
        let mut body = Vec::new();
        for v in [&BigUint::zero(), &n, &e, &d, &p, &q, &dp, &dq, &qinv] {
            body.extend_from_slice(&der_uint(v));
        }
        let pkcs1 = der_tlv(0x30, &body);
        let begin = concat!("-----BEGIN ", "RSA PRIVATE KEY-----");
        let end = concat!("-----END ", "RSA PRIVATE KEY-----");
        let pem = format!("{begin}\n{}\n{end}\n", base64_encode(&pkcs1));
        let key = parse_rsa_private_key_pem(&pem).expect("rsa test key");
        let jwk = rsa_public_jwk(&key, "test-kid-1");
        (key, jwk)
    })
}

pub(super) fn test_apple_p256_pem() -> String {
    let mut sec1_body = der_tlv(0x02, &[1]);
    sec1_body.extend_from_slice(&der_tlv(0x04, &P256_TEST_SCALAR));
    let sec1 = der_tlv(0x30, &sec1_body);
    let mut alg_body = der_tlv(0x06, &[0x2a, 0x86, 0x48, 0xce, 0x3d, 0x02, 0x01]);
    alg_body.extend_from_slice(&der_tlv(0x06, &[0x2a, 0x86, 0x48, 0xce, 0x3d, 0x03, 0x01, 0x07]));
    let mut pkcs8_body = der_tlv(0x02, &[0]);
    pkcs8_body.extend_from_slice(&der_tlv(0x30, &alg_body));
    pkcs8_body.extend_from_slice(&der_tlv(0x04, &sec1));
    let pkcs8 = der_tlv(0x30, &pkcs8_body);
    let begin = concat!("-----BEGIN ", "PRIVATE KEY-----");
    let end = concat!("-----END ", "PRIVATE KEY-----");
    format!("{begin}\\n{}\\n{end}", base64_encode(&pkcs8))
}

pub(super) fn sign_rs256_jwt(header: Value, payload: Value) -> String {
    let (key, _) = test_rsa_key();
    let h = base64url_encode(header.to_string().as_bytes());
    let p = base64url_encode(payload.to_string().as_bytes());
    let input = format!("{h}.{p}");
    let sig = rs256_sign(key, input.as_bytes()).expect("rs256 sign");
    format!("{input}.{}", base64url_encode(&sig))
}

pub(super) struct MockOutbound {
    responses: HashMap<String, (u16, Vec<u8>)>,
    recorded: Mutex<Vec<OutboundRequest>>,
}

impl MockOutbound {
    pub(super) fn new(entries: Vec<(&str, u16, Value)>) -> Self {
        let mut map = HashMap::new();
        for (url, status, val) in entries {
            map.insert(url.to_string(), (status, serde_json::to_vec(&val).unwrap()));
        }
        Self { responses: map, recorded: Mutex::new(Vec::new()) }
    }

    pub(super) fn calls(&self) -> Vec<OutboundRequest> {
        self.recorded.lock().unwrap().clone()
    }
}

impl OutboundHttpClient for MockOutbound {
    fn execute(&self, req: &OutboundRequest) -> Result<OutboundResponse, OutboundError> {
        self.recorded.lock().unwrap().push(req.clone());
        let Some((status, body)) = self.responses.get(&req.url) else {
            return Err(OutboundError::Network);
        };
        Ok(OutboundResponse {
            status: *status,
            headers: vec![("content-type".into(), "application/json".into())],
            body: Bytes::from(body.clone()),
        })
    }
}

pub(super) fn dev_config() -> ServerConfig {
    ServerConfig::from_env_map(|_| None).unwrap()
}

pub(super) fn prod_config() -> ServerConfig {
    ServerConfig::from_env_map(|k| match k {
        "NODE_ENV" => Some("production".into()),
        "AUTH_SESSION_SECRET" => Some("prod-session-secret-with-at-least-32-utf8-bytes".into()),
        _ => None,
    })
    .unwrap()
}

pub(super) fn make_req(method: HttpMethod, target: &str, headers: Vec<(&str, String)>, body: Vec<u8>) -> HttpRequest {
    let (path, normalized_lower_path, raw_query, query) = parse_request_target(target);
    HttpRequest {
        method,
        raw_target: target.into(),
        path,
        normalized_lower_path,
        raw_query,
        query,
        headers: headers.into_iter().map(|(k, v)| (k.to_ascii_lowercase(), v)).collect(),
        body: Bytes::from(body),
    }
}

pub(super) fn anon_ctx() -> RequestContext {
    RequestContext { request_id: "req-oauth".into(), auth_user: None, auth_source: None }
}

pub(super) fn user_ctx(user_id: &str) -> RequestContext {
    RequestContext {
        request_id: "req-oauth".into(),
        auth_user: Some(VerifiedSession { user_id: user_id.into(), session_version: 1, expires_at_ms: u64::MAX }),
        auth_source: None,
    }
}

pub(super) fn resp_json(res: &HttpResponse) -> Value {
    match &res.body {
        ResponseBody::Bytes(b) => serde_json::from_slice(b).unwrap_or(Value::Null),
        _ => Value::Null,
    }
}

pub(super) fn resp_header<'a>(res: &'a HttpResponse, name: &str) -> Option<&'a str> {
    res.headers.iter().find(|(k, _)| k.eq_ignore_ascii_case(name)).map(|(_, v)| v.as_ref())
}

pub(super) fn extract_set_cookie(res: &HttpResponse, name: &str) -> Option<(String, String)> {
    let prefix = format!("{name}=");
    for (k, v) in &res.headers {
        if k.eq_ignore_ascii_case("set-cookie") {
            if let Some(rest) = v.strip_prefix(&prefix) {
                return Some((rest.split(';').next().unwrap_or("").to_string(), v.to_string()));
            }
        }
    }
    None
}

pub(super) fn seed_user(storage: &InMemoryStorage, id: &str, email: &str, status: &str) {
    let _ = storage.create_user(UserRecord {
        id: id.into(), email: email.into(), name: Some("기존유저".into()), image: None,
        avatar: "#1F4435".into(), role: "user".into(),
        password_hash: Some("pbkdf2$sha256$100000$aaaaaaaaaaaaaaaaaaaaaa$bbbb".into()),
        email_verified_at: Some("2026-01-01T00:00:00.000Z".into()), status: status.into(),
        session_version: 1, linked_providers: BTreeSet::new(), created_at: "2026-01-01T00:00:00.000Z".into(),
        bio: None, creator_role_profile: None, region_settings: None, deleted_at: None,
    });
}

pub(super) fn session_cookie_pair(user_id: &str, cfg: &ServerConfig) -> String {
    let jwt = sign_session_jwt(user_id, 1, &cfg.auth_session_secret, NOW_MS);
    let wrapped = encrypt_session_cookie_token(&jwt, &cfg.auth_session_secret).unwrap();
    format!("{}={wrapped}", session_cookie_name(cfg))
}

#[test]
fn google_id_token_rejects_alg_none_tampered_claims_unconfigured_and_bad_origin() {
    let (cfg, storage, state) = (dev_config(), InMemoryStorage::new(), AuthExtendedState::new());
    let (_, jwk) = test_rsa_key();
    let outbound = MockOutbound::new(vec![(GOOGLE_JWKS_URL, 200, json!({ "keys": [jwk] }))]);

    let empty_env = OAuthEnv::from_map(|_| None);
    let req = make_req(HttpMethod::Post, "/api/auth/oauth/google/id-token", vec![("Origin", "http://localhost:5173".into())], serde_json::to_vec(&json!({ "idToken": "a.b.c" })).unwrap());
    assert_eq!(oauth_google_id_token_with_env(&req, &anon_ctx(), &cfg, &storage, &state, &outbound, false, &empty_env, NOW_MS, None).err().unwrap().status, 503);

    let env = OAuthEnv::from_map(|k| (k == "GOOGLE_OAUTH_CLIENT_ID").then(|| GOOGLE_CID.into()));
    let bad_origin = make_req(HttpMethod::Post, "/api/auth/oauth/google/id-token", vec![("Origin", "https://evil.example".into())], serde_json::to_vec(&json!({ "idToken": "a.b.c" })).unwrap());
    assert_eq!(oauth_google_id_token_with_env(&bad_origin, &anon_ctx(), &cfg, &storage, &state, &outbound, false, &env, NOW_MS, None).err().unwrap().status, 403);

    let now_s = NOW_MS / 1_000;
    let payload_b64 = base64url_encode(json!({ "iss": "https://accounts.google.com", "aud": GOOGLE_CID, "sub": "g-spoof", "email": "spoof@example.com", "email_verified": true, "exp": now_s + 300 }).to_string().as_bytes());
    let alg_none = format!("eyJhbGciOiJub25lIn0.{payload_b64}.sig");
    let none_req = make_req(HttpMethod::Post, "/api/auth/oauth/google/id-token", vec![("Origin", "http://localhost:5173".into())], serde_json::to_vec(&json!({ "idToken": alg_none })).unwrap());
    assert_eq!(oauth_google_id_token_with_env(&none_req, &anon_ctx(), &cfg, &storage, &state, &outbound, false, &env, NOW_MS, None).err().unwrap().status, 401);

    for bad_payload in [
        json!({ "iss": "https://evil.com", "aud": GOOGLE_CID, "sub": "g1", "email": "a@b.com", "email_verified": true, "exp": now_s + 300 }),
        json!({ "iss": "https://accounts.google.com", "aud": "other-aud", "sub": "g1", "email": "a@b.com", "email_verified": true, "exp": now_s + 300 }),
        json!({ "iss": "https://accounts.google.com", "aud": GOOGLE_CID, "sub": "g1", "email": "a@b.com", "email_verified": true, "exp": now_s - 10 }),
        json!({ "iss": "https://accounts.google.com", "aud": GOOGLE_CID, "sub": "g1", "email": "a@b.com", "email_verified": false, "exp": now_s + 300 }),
    ] {
        let tok = sign_rs256_jwt(json!({ "alg": "RS256", "kid": "test-kid-1" }), bad_payload);
        let r = make_req(HttpMethod::Post, "/api/auth/oauth/google/id-token", vec![("Origin", "http://localhost:5173".into())], serde_json::to_vec(&json!({ "idToken": tok })).unwrap());
        assert_eq!(oauth_google_id_token_with_env(&r, &anon_ctx(), &cfg, &storage, &state, &outbound, false, &env, NOW_MS, None).err().unwrap().status, 401);
    }
}

#[test]
fn google_id_token_verifies_rs256_caches_jwks_blocks_takeover_and_links_explicitly() {
    let (cfg, storage, state) = (dev_config(), InMemoryStorage::new(), AuthExtendedState::new());
    let (_, jwk) = test_rsa_key();
    let outbound = MockOutbound::new(vec![(GOOGLE_JWKS_URL, 200, json!({ "keys": [jwk] }))]);
    let env = OAuthEnv::from_map(|k| (k == "GOOGLE_OAUTH_CLIENT_ID").then(|| GOOGLE_CID.into()));
    let now_s = NOW_MS / 1_000;

    let tok1 = sign_rs256_jwt(json!({ "alg": "RS256", "kid": "test-kid-1" }), json!({
        "iss": "accounts.google.com", "aud": GOOGLE_CID, "sub": "g-sub-1",
        "email": "alice@example.com", "email_verified": true, "name": "앨리스", "exp": now_s + 300,
    }));
    let r1 = make_req(HttpMethod::Post, "/api/auth/oauth/google/id-token", vec![("Origin", "http://localhost:5173".into())], serde_json::to_vec(&json!({ "idToken": tok1 })).unwrap());
    let res1 = oauth_google_id_token_with_env(&r1, &anon_ctx(), &cfg, &storage, &state, &outbound, false, &env, NOW_MS, None).unwrap();
    assert_eq!(res1.status, 200);
    assert_eq!(resp_json(&res1)["user"]["email"], json!("alice@example.com"));
    assert!(extract_set_cookie(&res1, session_cookie_name(&cfg)).is_some());
    assert_eq!(outbound.calls().len(), 1);
    assert_eq!(oauth_google_id_token_with_env(&r1, &anon_ctx(), &cfg, &storage, &state, &outbound, false, &env, NOW_MS + 60_000, None).unwrap().status, 200);
    assert_eq!(outbound.calls().len(), 1);

    seed_user(&storage, "usr-local-1", "bob@example.com", "active");
    let tok_bob = sign_rs256_jwt(json!({ "alg": "RS256", "kid": "test-kid-1" }), json!({
        "iss": "https://accounts.google.com", "aud": GOOGLE_CID, "sub": "g-sub-bob",
        "email": "bob@example.com", "email_verified": true, "exp": now_s + 300,
    }));
    let r_bob = make_req(HttpMethod::Post, "/api/auth/oauth/google/id-token", vec![("Origin", "http://localhost:5173".into())], serde_json::to_vec(&json!({ "idToken": tok_bob })).unwrap());
    let err_takeover = oauth_google_id_token_with_env(&r_bob, &anon_ctx(), &cfg, &storage, &state, &outbound, false, &env, NOW_MS, None).err().unwrap();
    assert_eq!(err_takeover.status, 409);
    assert_eq!(err_takeover.body["code"], json!("ACCOUNT_LINK_REQUIRED"));

    let link_ok = oauth_google_id_token_with_env(&r_bob, &user_ctx("usr-local-1"), &cfg, &storage, &state, &outbound, true, &env, NOW_MS, None).unwrap();
    assert_eq!(link_ok.status, 200);
    assert_eq!(resp_json(&link_ok)["provider"], json!("google"));

    seed_user(&storage, "usr-local-2", "charlie@example.com", "active");
    let err_id = oauth_google_id_token_with_env(&r_bob, &user_ctx("usr-local-2"), &cfg, &storage, &state, &outbound, true, &env, NOW_MS, None).err().unwrap();
    assert_eq!(err_id.status, 409);
    assert_eq!(err_id.body["code"], json!("IDENTITY_ALREADY_LINKED"));

    let tok_other = sign_rs256_jwt(json!({ "alg": "RS256", "kid": "test-kid-1" }), json!({
        "iss": "https://accounts.google.com", "aud": GOOGLE_CID, "sub": "g-sub-other",
        "email": "other@example.com", "email_verified": true, "exp": now_s + 300,
    }));
    let r_other = make_req(HttpMethod::Post, "/api/auth/oauth/google/link", vec![("Origin", "http://localhost:5173".into())], serde_json::to_vec(&json!({ "idToken": tok_other })).unwrap());
    let err_prov = oauth_google_id_token_with_env(&r_other, &user_ctx("usr-local-1"), &cfg, &storage, &state, &outbound, true, &env, NOW_MS, None).err().unwrap();
    assert_eq!(err_prov.status, 409);
    assert_eq!(err_prov.body["code"], json!("PROVIDER_ALREADY_LINKED"));

    storage.admin_set_user_status("usr-local-1", "suspended", "2026-12-25T00:00:00.000Z").unwrap();
    assert_eq!(oauth_google_id_token_with_env(&r_bob, &anon_ctx(), &cfg, &storage, &state, &outbound, false, &env, NOW_MS, None).err().unwrap().status, 403);
}

#[test]
fn oauth_exchange_accepts_token_and_rejects_invalid_expired_and_replay_with_401() {
    let (cfg, storage, state) = (dev_config(), InMemoryStorage::new(), AuthExtendedState::new());
    seed_user(&storage, "u-ex-1", "ex@example.com", "active");
    state.seed_oauth_exchange_code("tok-once-123", "u-ex-1", 60_000);

    let req = make_req(HttpMethod::Post, "/api/auth/oauth/exchange", vec![], serde_json::to_vec(&json!({ "token": "tok-once-123" })).unwrap());
    let ok = oauth_exchange(&req, &cfg, &storage, &state).unwrap();
    assert_eq!(ok.status, 200);
    assert_eq!(resp_json(&ok)["user"]["id"], json!("u-ex-1"));
    assert!(extract_set_cookie(&ok, session_cookie_name(&cfg)).is_some());
    assert_eq!(oauth_exchange(&req, &cfg, &storage, &state).err().unwrap().status, 401);

    let empty_req = make_req(HttpMethod::Post, "/api/auth/oauth/exchange", vec![], b"{}".to_vec());
    assert_eq!(oauth_exchange(&empty_req, &cfg, &storage, &state).err().unwrap().status, 401);
}

#[test]
fn oauth_demo_enforces_prod_block_503_real_configured_409_and_dev_enabled_200() {
    let (storage, state) = (InMemoryStorage::new(), AuthExtendedState::new());
    let req = make_req(HttpMethod::Post, "/api/auth/oauth/kakao/demo", vec![], vec![]);
    let demo_env = OAuthEnv::from_map(|k| (k == "AUTH_SOCIAL_DEMO_ENABLED").then(|| "true".into()));
    let off_env = OAuthEnv::from_map(|_| None);
    let real_env = OAuthEnv::from_map(|k| match k {
        "AUTH_SOCIAL_DEMO_ENABLED" => Some("true".into()),
        "KAKAO_REST_API_KEY" => Some("kakao-key".into()),
        "KAKAO_CLIENT_SECRET" => Some("kakao-sec".into()),
        _ => None,
    });
    assert_eq!(oauth_demo_with_env("kakao", &req, &prod_config(), &storage, &state, &demo_env, NOW_MS).err().unwrap().status, 503);
    assert_eq!(oauth_demo_with_env("kakao", &req, &dev_config(), &storage, &state, &off_env, NOW_MS).err().unwrap().status, 503);
    assert_eq!(oauth_demo_with_env("kakao", &req, &dev_config(), &storage, &state, &real_env, NOW_MS).err().unwrap().status, 409);

    let ok = oauth_demo_with_env("kakao", &req, &dev_config(), &storage, &state, &demo_env, NOW_MS).unwrap();
    assert_eq!(ok.status, 200);
    let body = resp_json(&ok);
    assert_eq!(body["ok"], json!(true));
    assert_eq!(body["demo"], json!(true));
    assert_eq!(body["user"]["email"], json!("demo.kakao@webdex.local"));
}
