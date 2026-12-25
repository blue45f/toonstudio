#![forbid(unsafe_code)]

use serde_json::json;

use super::jwks::{apple_nonce_for_state, APPLE_JWKS_URL};
use super::providers::{OAuthEnv, OAuthProvider};
use super::state_cookies::{
    oauth_link_session_cookie_name, oauth_pkce_cookie_name, oauth_state_cookie_name,
};
use super::tests::{
    dev_config, extract_set_cookie, make_req, prod_config, resp_header, seed_user,
    session_cookie_pair, sign_rs256_jwt, test_apple_p256_pem, test_rsa_key, MockOutbound,
    APPLE_KEY_ID, APPLE_SERVICE_ID, APPLE_TEAM_ID, NOW_MS, P256_TEST_SCALAR,
};
use super::{oauth_apple_callback_with_env, oauth_callback_core, oauth_start_with_env};
use crate::crypto::{base64url_decode, base64url_encode, sha256};
use crate::http_types::{parse_query_map, percent_encode_component, HttpMethod};
use crate::routes::auth_extended::AuthExtendedState;
use crate::routes::production_collaboration::web_push_crypto::{
    public_key_from_private, verify_es256_signature,
};
use crate::storage::{CoreStorage, InMemoryStorage};

#[test]
fn github_pkce_start_callback_ignores_query_email_and_recovers_duplicate_callback() {
    let (cfg, storage, state) = (dev_config(), InMemoryStorage::new(), AuthExtendedState::new());
    let env = OAuthEnv::from_map(|k| match k {
        "GITHUB_OAUTH_CLIENT_ID" => Some("gh-cid".into()),
        "GITHUB_OAUTH_CLIENT_SECRET" => Some("gh-sec".into()),
        "OAUTH_REDIRECT_BASE_URL" => Some("https://api.toonstudio.test".into()),
        "WEB_APP_BASE_URL" => Some("https://web.toonstudio.test".into()),
        _ => None,
    });

    let start_req = make_req(HttpMethod::Get, "/api/auth/oauth/github/start", vec![], vec![]);
    let start_res = oauth_start_with_env("github", &start_req, &cfg, &storage, &state, None, &env, NOW_MS).unwrap();
    assert_eq!(start_res.status, 302);
    let loc = resp_header(&start_res, "location").unwrap();
    assert!(loc.starts_with("https://github.com/login/oauth/authorize?"));
    assert!(loc.contains("code_challenge_method=S256"));
    assert!(loc.contains("scope=user%3Aemail"));
    assert!(loc.contains("redirect_uri=https%3A%2F%2Fapi.toonstudio.test%2Fapi%2Fauth%2Foauth%2Fgithub%2Fcallback"));

    let (state_val, state_hdr) = extract_set_cookie(&start_res, &oauth_state_cookie_name(OAuthProvider::Github, false)).unwrap();
    let (pkce_val, _) = extract_set_cookie(&start_res, &oauth_pkce_cookie_name(OAuthProvider::Github, false)).unwrap();
    assert!(state_hdr.contains("SameSite=Lax"));
    assert!(loc.contains(&format!("code_challenge={}", base64url_encode(&sha256(pkce_val.as_bytes())))));

    let outbound = MockOutbound::new(vec![
        ("https://github.com/login/oauth/access_token", 200, json!({ "access_token": "gho_real_tok" })),
        ("https://api.github.com/user", 200, json!({ "id": 777, "login": "octo", "name": "옥토", "avatar_url": "https://img/a.png" })),
        (
            "https://api.github.com/user/emails",
            200,
            json!([
                { "email": "unverified@example.com", "primary": true, "verified": false },
                { "email": "real@github.example", "primary": false, "verified": true }
            ]),
        ),
    ]);

    let cb_target = format!(
        "/api/auth/oauth/github/callback?code=gh-code-1&state={}&email=attacker@evil.com",
        percent_encode_component(&state_val)
    );
    let cookie_hdr = format!(
        "{}={}; {}={}",
        oauth_state_cookie_name(OAuthProvider::Github, false),
        state_val,
        oauth_pkce_cookie_name(OAuthProvider::Github, false),
        pkce_val,
    );
    let cb_req = make_req(HttpMethod::Get, &cb_target, vec![("Cookie", cookie_hdr)], vec![]);
    let cb_res = oauth_callback_core(
        "github", cb_req.query_first("code"), cb_req.query_first("state"), None, None,
        &cb_req, &cfg, &storage, &state, &outbound, &env, NOW_MS + 1_000, None,
    );
    assert_eq!(cb_res.status, 302);
    assert_eq!(resp_header(&cb_res, "location"), Some("https://web.toonstudio.test/auth/callback#session=1"));
    let created = storage.find_user_by_email("real@github.example").unwrap();
    assert!(storage.find_user_by_email("attacker@evil.com").is_none());
    let calls = outbound.calls();
    let token_body = std::str::from_utf8(calls[0].body.as_ref().unwrap()).unwrap();
    assert!(token_body.contains(&format!("code_verifier={pkce_val}")));

    // Duplicate callback recovers #session=1 when valid session cookie already exists
    let dup_req = make_req(HttpMethod::Get, &cb_target, vec![("Cookie", session_cookie_pair(&created.id, &cfg))], vec![]);
    let dup_res = oauth_callback_core(
        "github", dup_req.query_first("code"), dup_req.query_first("state"), None, None,
        &dup_req, &cfg, &storage, &state, &outbound, &env, NOW_MS + 2_000, None,
    );
    assert_eq!(resp_header(&dup_res, "location"), Some("https://web.toonstudio.test/auth/callback#session=1"));
}

#[test]
fn google_start_params_and_callback_blocks_email_auto_linking() {
    let (cfg, storage, state) = (dev_config(), InMemoryStorage::new(), AuthExtendedState::new());
    seed_user(&storage, "u-existing", "taken@example.com", "active");
    let env = OAuthEnv::from_map(|k| match k {
        "GOOGLE_OAUTH_CLIENT_ID" => Some("g-cid".into()),
        "GOOGLE_OAUTH_CLIENT_SECRET" => Some("g-sec".into()),
        "WEB_APP_BASE_URL" => Some("https://web.toonstudio.test".into()),
        _ => None,
    });
    let start_req = make_req(HttpMethod::Get, "/api/auth/oauth/google/start", vec![], vec![]);
    let start_res = oauth_start_with_env("google", &start_req, &cfg, &storage, &state, None, &env, NOW_MS).unwrap();
    let loc = resp_header(&start_res, "location").unwrap();
    assert!(loc.contains("access_type=offline"));
    assert!(loc.contains("prompt=select_account"));
    let (state_val, _) = extract_set_cookie(&start_res, &oauth_state_cookie_name(OAuthProvider::Google, false)).unwrap();

    let outbound = MockOutbound::new(vec![
        ("https://oauth2.googleapis.com/token", 200, json!({ "access_token": "ya29.tok" })),
        ("https://openidconnect.googleapis.com/v1/userinfo", 200, json!({ "sub": "g-999", "email": "taken@example.com", "email_verified": true })),
    ]);
    let cb_req = make_req(
        HttpMethod::Get,
        &format!("/api/auth/oauth/google/callback?code=c1&state={}", percent_encode_component(&state_val)),
        vec![("Cookie", format!("{}={state_val}", oauth_state_cookie_name(OAuthProvider::Google, false)))],
        vec![],
    );
    let cb_res = oauth_callback_core(
        "google", cb_req.query_first("code"), cb_req.query_first("state"), None, None,
        &cb_req, &cfg, &storage, &state, &outbound, &env, NOW_MS + 1_000, None,
    );
    assert_eq!(resp_header(&cb_res, "location"), Some("https://web.toonstudio.test/auth/callback#error=account_link_required"));
}

#[test]
fn apple_form_post_link_verifies_es256_client_secret_and_rs256_id_token() {
    let (cfg, storage, state) = (prod_config(), InMemoryStorage::new(), AuthExtendedState::new());
    seed_user(&storage, "u-apple-link", "owner@example.com", "active");
    let apple_pem = test_apple_p256_pem();
    let env = OAuthEnv::from_map(|k| match k {
        "APPLE_SERVICE_ID" => Some(APPLE_SERVICE_ID.into()),
        "APPLE_TEAM_ID" => Some(APPLE_TEAM_ID.into()),
        "APPLE_KEY_ID" => Some(APPLE_KEY_ID.into()),
        "APPLE_PRIVATE_KEY" => Some(apple_pem.clone()),
        "WEB_APP_BASE_URL" => Some("https://www.toonstudio.cloud".into()),
        _ => None,
    });

    let link_start_req = make_req(
        HttpMethod::Get,
        "/api/auth/oauth/apple/link/start",
        vec![("Cookie", session_cookie_pair("u-apple-link", &cfg))],
        vec![],
    );
    let start_res = oauth_start_with_env("apple", &link_start_req, &cfg, &storage, &state, Some("u-apple-link"), &env, NOW_MS).unwrap();
    assert_eq!(start_res.status, 302);
    let loc = resp_header(&start_res, "location").unwrap();
    assert!(loc.contains("response_mode=form_post"));
    let (state_val, state_hdr) = extract_set_cookie(&start_res, &oauth_state_cookie_name(OAuthProvider::Apple, true)).unwrap();
    assert!(state_hdr.starts_with("__Host-toonstudio-oauth-state-apple="));
    assert!(state_hdr.contains("SameSite=None"));
    assert!(state_hdr.contains("Path=/"));
    let (link_sess_val, _) = extract_set_cookie(&start_res, &oauth_link_session_cookie_name(OAuthProvider::Apple, true)).unwrap();
    assert!(loc.contains(&format!("nonce={}", apple_nonce_for_state(&state_val))));

    let (_, jwk) = test_rsa_key();
    let now_s = NOW_MS / 1_000;
    let apple_id_token = sign_rs256_jwt(
        json!({ "alg": "RS256", "kid": "test-kid-1" }),
        json!({
            "iss": "https://appleid.apple.com", "aud": APPLE_SERVICE_ID, "sub": "apple-sub-001",
            "email": "owner@example.com", "email_verified": "true",
            "nonce": apple_nonce_for_state(&state_val), "iat": now_s - 5, "exp": now_s + 300,
        }),
    );
    let outbound = MockOutbound::new(vec![
        ("https://appleid.apple.com/auth/token", 200, json!({ "id_token": apple_id_token })),
        (APPLE_JWKS_URL, 200, json!({ "keys": [jwk] })),
    ]);

    let form_body = format!(
        "code=apple-code-1&state={}&user={}",
        percent_encode_component(&state_val),
        percent_encode_component(r#"{"name":{"firstName":"민수","lastName":"김"}}"#)
    );
    let cb_cookies = format!(
        "{}={}; {}={}",
        oauth_state_cookie_name(OAuthProvider::Apple, true),
        state_val,
        oauth_link_session_cookie_name(OAuthProvider::Apple, true),
        link_sess_val
    );
    let cb_req = make_req(
        HttpMethod::Post,
        "/api/auth/oauth/apple/callback",
        vec![("Content-Type", "application/x-www-form-urlencoded".into()), ("Cookie", cb_cookies)],
        form_body.into_bytes(),
    );
    let cb_res = oauth_apple_callback_with_env(&cb_req, &cfg, &storage, &state, &outbound, &env, NOW_MS + 1_000, None).unwrap();
    assert_eq!(cb_res.status, 302);
    assert_eq!(resp_header(&cb_res, "location"), Some("https://www.toonstudio.cloud/auth/callback#linked=apple"));

    let calls = outbound.calls();
    let token_form = parse_query_map(std::str::from_utf8(calls[0].body.as_ref().unwrap()).unwrap());
    let client_secret = token_form.get("client_secret").unwrap()[0].as_str();
    let parts: Vec<&str> = client_secret.split('.').collect();
    assert_eq!(parts.len(), 3);
    let sig64: [u8; 64] = base64url_decode(parts[2]).unwrap().try_into().unwrap();
    let pub_key = public_key_from_private(&P256_TEST_SCALAR).unwrap();
    assert!(verify_es256_signature(&pub_key, format!("{}.{}", parts[0], parts[1]).as_bytes(), &sig64));
}

#[test]
fn unlink_google_clears_oauth_subjects_blocks_old_sub_and_allows_relink() {
    use super::jwks::GOOGLE_JWKS_URL;
    use super::oauth_google_id_token_with_env;
    use super::tests::{anon_ctx, resp_json, user_ctx, GOOGLE_CID};
    use crate::aes_gcm::VerifiedSession;
    use crate::routes::auth;
    use crate::security_middleware::RequestContext;

    let (cfg, storage, state) = (dev_config(), InMemoryStorage::new(), AuthExtendedState::new());
    let (_, jwk) = test_rsa_key();
    let outbound = MockOutbound::new(vec![(GOOGLE_JWKS_URL, 200, json!({ "keys": [jwk] }))]);
    let env = OAuthEnv::from_map(|k| (k == "GOOGLE_OAUTH_CLIENT_ID").then(|| GOOGLE_CID.into()));
    let now_s = NOW_MS / 1_000;

    // 1) extra_providers path: password user links Google -> unlinks -> old sub cannot login -> new sub can link
    seed_user(&storage, "u-victim", "victim@example.com", "active");
    let tok_old = sign_rs256_jwt(json!({ "alg": "RS256", "kid": "test-kid-1" }), json!({
        "iss": "https://accounts.google.com", "aud": GOOGLE_CID, "sub": "g-sub-old",
        "email": "victim@example.com", "email_verified": true, "exp": now_s + 300,
    }));
    let link_old_req = make_req(HttpMethod::Post, "/api/auth/oauth/google/link", vec![("Origin", "http://localhost:5173".into())], serde_json::to_vec(&json!({ "idToken": tok_old })).unwrap());
    assert_eq!(oauth_google_id_token_with_env(&link_old_req, &user_ctx("u-victim"), &cfg, &storage, &state, &outbound, true, &env, NOW_MS, None).unwrap().status, 200);

    let unlink_req = make_req(HttpMethod::Delete, "/api/auth/accounts/google", vec![], vec![]);
    let unlink_res = auth::handle_with_ext(&unlink_req, &user_ctx("u-victim"), &cfg, &storage, Some(&state)).unwrap().unwrap();
    assert_eq!(unlink_res.status, 200);
    assert!(state.find_oauth_subject("google", "g-sub-old").is_none());

    let relogin_old_req = make_req(HttpMethod::Post, "/api/auth/oauth/google/id-token", vec![("Origin", "http://localhost:5173".into())], serde_json::to_vec(&json!({ "idToken": tok_old })).unwrap());
    let relogin_err = oauth_google_id_token_with_env(&relogin_old_req, &anon_ctx(), &cfg, &storage, &state, &outbound, false, &env, NOW_MS, None).err().unwrap();
    assert_eq!(relogin_err.status, 409);
    assert_eq!(relogin_err.body["code"], json!("ACCOUNT_LINK_REQUIRED"));

    let tok_new = sign_rs256_jwt(json!({ "alg": "RS256", "kid": "test-kid-1" }), json!({
        "iss": "https://accounts.google.com", "aud": GOOGLE_CID, "sub": "g-sub-new",
        "email": "replacement@example.com", "email_verified": true, "exp": now_s + 300,
    }));
    let link_new_req = make_req(HttpMethod::Post, "/api/auth/oauth/google/link", vec![("Origin", "http://localhost:5173".into())], serde_json::to_vec(&json!({ "idToken": tok_new })).unwrap());
    let ctx_v2 = RequestContext {
        request_id: "req-v2".into(),
        auth_user: Some(VerifiedSession { user_id: "u-victim".into(), session_version: 2, expires_at_ms: u64::MAX }),
        auth_source: None,
    };
    let link_new_res = oauth_google_id_token_with_env(&link_new_req, &ctx_v2, &cfg, &storage, &state, &outbound, true, &env, NOW_MS, None).unwrap();
    assert_eq!(link_new_res.status, 200);
    assert_eq!(resp_json(&link_new_res)["provider"], json!("google"));

    // 2) storage.unlink_provider path: user with stored linked_providers={"google"} + password
    let tok_born = sign_rs256_jwt(json!({ "alg": "RS256", "kid": "test-kid-1" }), json!({
        "iss": "https://accounts.google.com", "aud": GOOGLE_CID, "sub": "g-sub-born",
        "email": "born@example.com", "email_verified": true, "exp": now_s + 300,
    }));
    let born_req = make_req(HttpMethod::Post, "/api/auth/oauth/google/id-token", vec![("Origin", "http://localhost:5173".into())], serde_json::to_vec(&json!({ "idToken": tok_born })).unwrap());
    let born_res = oauth_google_id_token_with_env(&born_req, &anon_ctx(), &cfg, &storage, &state, &outbound, false, &env, NOW_MS, None).unwrap();
    let born_id = resp_json(&born_res)["user"]["id"].as_str().unwrap().to_string();
    // Give born user a second provider via github so unlink_provider can remove stored google
    state.link_oauth_subject("github", "gh-sub-born", &born_id).unwrap();
    let born_unlink = auth::handle_with_ext(&unlink_req, &user_ctx(&born_id), &cfg, &storage, Some(&state)).unwrap().unwrap();
    assert_eq!(born_unlink.status, 200);
    assert!(state.find_oauth_subject("google", "g-sub-born").is_none());
    let born_relogin = oauth_google_id_token_with_env(&born_req, &anon_ctx(), &cfg, &storage, &state, &outbound, false, &env, NOW_MS, None).err().unwrap();
    assert_eq!(born_relogin.status, 409);

    // 3) storage.unlink_provider (changed==true) path: user has both password_hash AND stored linked_providers={"google"}
    let mut pw_g_providers = std::collections::BTreeSet::new();
    pw_g_providers.insert("google".to_string());
    storage.create_user(crate::storage_types::UserRecord {
        id: "u-pw-g".into(), email: "pwg@example.com".into(), name: Some("비번구글".into()), image: None,
        avatar: "#1F4435".into(), role: "user".into(),
        password_hash: Some("pbkdf2$sha256$100000$aaaaaaaaaaaaaaaaaaaaaa$bbbb".into()),
        email_verified_at: Some("2026-01-01T00:00:00.000Z".into()), status: "active".into(),
        session_version: 1, linked_providers: pw_g_providers, created_at: "2026-01-01T00:00:00.000Z".into(),
        bio: None, creator_role_profile: None, region_settings: None, deleted_at: None,
    }).unwrap();
    state.insert_oauth_subject("google", "g-sub-pw-g", "u-pw-g").unwrap();
    let pw_g_unlink = auth::handle_with_ext(&unlink_req, &user_ctx("u-pw-g"), &cfg, &storage, Some(&state)).unwrap().unwrap();
    assert_eq!(pw_g_unlink.status, 200);
    assert!(state.find_oauth_subject("google", "g-sub-pw-g").is_none());
    let tok_pw_g_old = sign_rs256_jwt(json!({ "alg": "RS256", "kid": "test-kid-1" }), json!({
        "iss": "https://accounts.google.com", "aud": GOOGLE_CID, "sub": "g-sub-pw-g",
        "email": "pwg@example.com", "email_verified": true, "exp": now_s + 300,
    }));
    let relogin_pw_g = make_req(HttpMethod::Post, "/api/auth/oauth/google/id-token", vec![("Origin", "http://localhost:5173".into())], serde_json::to_vec(&json!({ "idToken": tok_pw_g_old })).unwrap());
    assert_eq!(oauth_google_id_token_with_env(&relogin_pw_g, &anon_ctx(), &cfg, &storage, &state, &outbound, false, &env, NOW_MS, None).err().unwrap().status, 409);
    let ctx_pw_g_v2 = RequestContext {
        request_id: "req-pw-g-v2".into(),
        auth_user: Some(VerifiedSession { user_id: "u-pw-g".into(), session_version: 2, expires_at_ms: u64::MAX }),
        auth_source: None,
    };
    let tok_pw_g_new = sign_rs256_jwt(json!({ "alg": "RS256", "kid": "test-kid-1" }), json!({
        "iss": "https://accounts.google.com", "aud": GOOGLE_CID, "sub": "g-sub-pw-g-new",
        "email": "pwg-new@example.com", "email_verified": true, "exp": now_s + 300,
    }));
    let relink_pw_g = make_req(HttpMethod::Post, "/api/auth/oauth/google/link", vec![("Origin", "http://localhost:5173".into())], serde_json::to_vec(&json!({ "idToken": tok_pw_g_new })).unwrap());
    assert_eq!(oauth_google_id_token_with_env(&relink_pw_g, &ctx_pw_g_v2, &cfg, &storage, &state, &outbound, true, &env, NOW_MS, None).unwrap().status, 200);
}

#[test]
fn github_unverified_email_prevents_synthetic_local_email_pre_hijacking() {
    use crate::routes::auth;
    use super::tests::anon_ctx;

    let (cfg, storage, state) = (dev_config(), InMemoryStorage::new(), AuthExtendedState::new());
    let env = OAuthEnv::from_map(|k| match k {
        "GITHUB_OAUTH_CLIENT_ID" => Some("gh-cid".into()),
        "GITHUB_OAUTH_CLIENT_SECRET" => Some("gh-sec".into()),
        "WEB_APP_BASE_URL" => Some("https://web.toonstudio.test".into()),
        _ => None,
    });

    // Attacker pre-registers deterministic synthetic address github_12345@github.local
    let signup_req = make_req(
        HttpMethod::Post,
        "/api/auth/signup",
        vec![],
        serde_json::to_vec(&json!({
            "email": "github_12345@github.local",
            "password": "attacker-passphrase-12345",
            "name": "공격자",
        }))
        .unwrap(),
    );
    let signup_res = auth::handle_with_ext(&signup_req, &anon_ctx(), &cfg, &storage, Some(&state)).unwrap().unwrap();
    assert_eq!(signup_res.status, 201);
    let attacker = storage.find_user_by_email("github_12345@github.local").unwrap();

    // Victim signs in via GitHub id=12345 with NO verified email
    let start_req = make_req(HttpMethod::Get, "/api/auth/oauth/github/start", vec![], vec![]);
    let start_res = oauth_start_with_env("github", &start_req, &cfg, &storage, &state, None, &env, NOW_MS).unwrap();
    let (state_val, _) = extract_set_cookie(&start_res, &oauth_state_cookie_name(OAuthProvider::Github, false)).unwrap();
    let (pkce_val, _) = extract_set_cookie(&start_res, &oauth_pkce_cookie_name(OAuthProvider::Github, false)).unwrap();

    let outbound = MockOutbound::new(vec![
        ("https://github.com/login/oauth/access_token", 200, json!({ "access_token": "gho_vic" })),
        ("https://api.github.com/user", 200, json!({ "id": 12345, "login": "victim" })),
        ("https://api.github.com/user/emails", 200, json!([])),
    ]);
    let cb_req = make_req(
        HttpMethod::Get,
        &format!("/api/auth/oauth/github/callback?code=gh-c&state={}", percent_encode_component(&state_val)),
        vec![("Cookie", format!("{}={state_val}; {}={pkce_val}", oauth_state_cookie_name(OAuthProvider::Github, false), oauth_pkce_cookie_name(OAuthProvider::Github, false)))],
        vec![],
    );
    let cb_res = oauth_callback_core(
        "github", cb_req.query_first("code"), cb_req.query_first("state"), None, None,
        &cb_req, &cfg, &storage, &state, &outbound, &env, NOW_MS + 1_000, None,
    );
    assert_eq!(cb_res.status, 302);
    assert_eq!(resp_header(&cb_res, "location"), Some("https://web.toonstudio.test/auth/callback#session=1"));

    let victim_uid = state.find_oauth_subject("github", "12345").expect("victim subject");
    assert_ne!(victim_uid, attacker.id);
    let victim = storage.find_user_by_id(&victim_uid).unwrap();
    assert_ne!(victim.email, "github_12345@github.local");
    assert!(victim.email.starts_with("github_") && victim.email.ends_with("@github.local"));
    let attacker_after = storage.find_user_by_id(&attacker.id).unwrap();
    assert!(attacker_after.linked_providers.is_empty());
}

#[test]
fn confirm_account_merge_rebinds_oauth_subjects_and_rejects_provider_conflict() {
    use super::jwks::GOOGLE_JWKS_URL;
    use super::oauth_google_id_token_with_env;
    use super::tests::{anon_ctx, resp_json, user_ctx, GOOGLE_CID};
    use crate::routes::auth_extended;

    let (cfg, storage, state) = (dev_config(), InMemoryStorage::new(), AuthExtendedState::new());
    let (_, jwk) = test_rsa_key();
    let outbound = MockOutbound::new(vec![(GOOGLE_JWKS_URL, 200, json!({ "keys": [jwk] }))]);
    let env = OAuthEnv::from_map(|k| (k == "GOOGLE_OAUTH_CLIENT_ID").then(|| GOOGLE_CID.into()));
    let now_s = NOW_MS / 1_000;

    seed_user(&storage, "user-a", "a@example.com", "active");
    let tok_b = sign_rs256_jwt(json!({ "alg": "RS256", "kid": "test-kid-1" }), json!({
        "iss": "https://accounts.google.com", "aud": GOOGLE_CID, "sub": "sub-b",
        "email": "b@example.com", "email_verified": true, "exp": now_s + 300,
    }));
    let login_b_req = make_req(HttpMethod::Post, "/api/auth/oauth/google/id-token", vec![("Origin", "http://localhost:5173".into())], serde_json::to_vec(&json!({ "idToken": tok_b })).unwrap());
    let login_b = oauth_google_id_token_with_env(&login_b_req, &anon_ctx(), &cfg, &storage, &state, &outbound, false, &env, NOW_MS, None).unwrap();
    let user_b_id = resp_json(&login_b)["user"]["id"].as_str().unwrap().to_string();

    let code_req = make_req(HttpMethod::Post, "/api/auth/account-merge/code", vec![], b"{}".to_vec());
    let code_res = auth_extended::handle(&code_req, &user_ctx(&user_b_id), &cfg, &storage, &state, &outbound).unwrap().unwrap();
    let merge_token = resp_json(&code_res)["token"].as_str().unwrap().to_string();

    let confirm_req = make_req(HttpMethod::Post, "/api/auth/account-merge/confirm", vec![], serde_json::to_vec(&json!({ "token": merge_token })).unwrap());
    let confirm_res = auth_extended::handle(&confirm_req, &user_ctx("user-a"), &cfg, &storage, &state, &outbound).unwrap().unwrap();
    assert_eq!(confirm_res.status, 200);
    assert_eq!(state.find_oauth_subject("google", "sub-b").as_deref(), Some("user-a"));

    // Subsequent Google login with sub-b resolves to user-a, NOT AccountBlocked!
    let relogin = oauth_google_id_token_with_env(&login_b_req, &anon_ctx(), &cfg, &storage, &state, &outbound, false, &env, NOW_MS, None).unwrap();
    assert_eq!(relogin.status, 200);
    assert_eq!(resp_json(&relogin)["user"]["id"], json!("user-a"));

    // Conflict: merging user C (who also has Google sub-c) into user A (who now has Google sub-b) rejects with 409 before mutating merged_into
    let tok_c = sign_rs256_jwt(json!({ "alg": "RS256", "kid": "test-kid-1" }), json!({
        "iss": "https://accounts.google.com", "aud": GOOGLE_CID, "sub": "sub-c",
        "email": "c@example.com", "email_verified": true, "exp": now_s + 300,
    }));
    let login_c_req = make_req(HttpMethod::Post, "/api/auth/oauth/google/id-token", vec![("Origin", "http://localhost:5173".into())], serde_json::to_vec(&json!({ "idToken": tok_c })).unwrap());
    let user_c_id = resp_json(&oauth_google_id_token_with_env(&login_c_req, &anon_ctx(), &cfg, &storage, &state, &outbound, false, &env, NOW_MS, None).unwrap())["user"]["id"].as_str().unwrap().to_string();
    let code_c = resp_json(&auth_extended::handle(&code_req, &user_ctx(&user_c_id), &cfg, &storage, &state, &outbound).unwrap().unwrap())["token"].as_str().unwrap().to_string();
    let conflict_req = make_req(HttpMethod::Post, "/api/auth/account-merge/confirm", vec![], serde_json::to_vec(&json!({ "token": code_c })).unwrap());
    let conflict_err = auth_extended::handle(&conflict_req, &user_ctx("user-a"), &cfg, &storage, &state, &outbound).err().unwrap();
    assert_eq!(conflict_err.status, 409);
    assert_eq!(conflict_err.body["code"], json!("ACCOUNT_MERGE_PROVIDER_CONFLICT"));
    assert!(!state.is_user_merged(&user_c_id));
    assert_eq!(state.find_oauth_subject("google", "sub-c").as_deref(), Some(user_c_id.as_str()));
}

#[test]
fn apple_callback_never_redirects_to_cross_site_origin_in_dev_mode() {
    let (cfg, storage, state) = (dev_config(), InMemoryStorage::new(), AuthExtendedState::new());
    let apple_pem = test_apple_p256_pem();
    let env = OAuthEnv::from_map(|k| match k {
        "APPLE_SERVICE_ID" => Some(APPLE_SERVICE_ID.into()),
        "APPLE_TEAM_ID" => Some(APPLE_TEAM_ID.into()),
        "APPLE_KEY_ID" => Some(APPLE_KEY_ID.into()),
        "APPLE_PRIVATE_KEY" => Some(apple_pem.clone()),
        _ => None,
    });
    let outbound = MockOutbound::new(vec![]);
    let expected_prefix = format!("https://{}/auth/callback#", cfg.canonical_host);
    for evil_origin in [
        "https://appleid.apple.com",
        "https://evil.example",
        "http://localhost:80@evil.example",
    ] {
        let cb_req = make_req(
            HttpMethod::Post,
            "/api/auth/oauth/apple/callback",
            vec![
                ("Content-Type", "application/x-www-form-urlencoded".into()),
                ("Origin", evil_origin.into()),
            ],
            b"code=c&state=bad".to_vec(),
        );
        let res = oauth_apple_callback_with_env(&cb_req, &cfg, &storage, &state, &outbound, &env, NOW_MS, None).unwrap();
        assert_eq!(res.status, 302);
        let loc = resp_header(&res, "location").unwrap();
        assert!(loc.starts_with(&expected_prefix), "unexpected redirect for {evil_origin}: {loc}");
    }
    let dev_req = make_req(HttpMethod::Get, "/api/auth/oauth/apple/start", vec![("Origin", "http://localhost:5173".into())], vec![]);
    assert_eq!(crate::routes::auth_extended::resolve_web_base(&dev_req, &cfg), "http://localhost:5173");
}

#[test]
fn outbound_oauth_http_does_not_hold_auth_journal_lock() {
    use std::sync::{Arc, Mutex};
    use std::time::Duration;
    use bytes::Bytes;
    use super::jwks::GOOGLE_JWKS_URL;
    use super::tests::{resp_json, GOOGLE_CID};
    use crate::outbound_http::{OutboundError, OutboundHttpClient, OutboundRequest, OutboundResponse};
    use crate::routes::{dispatch_request, CoreState};
    use crate::rust_db_adapter::RustDbStorage;

    struct EnvGuard { key: &'static str, prev: Option<String> }
    impl EnvGuard {
        fn set(key: &'static str, val: &str) -> Self {
            let prev = std::env::var(key).ok();
            std::env::set_var(key, val);
            Self { key, prev }
        }
    }
    impl Drop for EnvGuard {
        fn drop(&mut self) {
            match &self.prev {
                Some(v) => std::env::set_var(self.key, v),
                None => std::env::remove_var(self.key),
            }
        }
    }

    struct ConcurrentProbeOutbound {
        jwks_body: Vec<u8>,
        state_slot: Arc<Mutex<Option<Arc<CoreState>>>>,
    }
    impl OutboundHttpClient for ConcurrentProbeOutbound {
        fn execute(&self, req: &OutboundRequest) -> Result<OutboundResponse, OutboundError> {
            assert_eq!(req.url, GOOGLE_JWKS_URL);
            let core = self.state_slot.lock().unwrap().as_ref().unwrap().clone();
            let (tx, rx) = std::sync::mpsc::channel();
            std::thread::spawn(move || {
                let probe = make_req(HttpMethod::Get, "/api/auth/providers", vec![], vec![]);
                let res = dispatch_request(&probe, &core);
                let _ = tx.send(res.status);
            });
            let status = rx.recv_timeout(Duration::from_secs(2))
                .expect("Journal::auth must NOT be held during outbound OAuth HTTP");
            assert_eq!(status, 200);
            Ok(OutboundResponse {
                status: 200,
                headers: vec![("content-type".into(), "application/json".into())],
                body: Bytes::from(self.jwks_body.clone()),
            })
        }
    }

    let _guard = EnvGuard::set("GOOGLE_OAUTH_CLIENT_ID", GOOGLE_CID);
    let (_, jwk) = test_rsa_key();
    let jwks_body = serde_json::to_vec(&json!({ "keys": [jwk] })).unwrap();
    let state_slot = Arc::new(Mutex::new(None));
    let outbound = Arc::new(ConcurrentProbeOutbound { jwks_body, state_slot: state_slot.clone() });
    let db = Arc::new(RustDbStorage::open_in_memory().unwrap());
    let mut state = CoreState::with_storage(dev_config(), db, "rust-db-test");
    state.outbound = outbound;
    let state = Arc::new(state);
    *state_slot.lock().unwrap() = Some(state.clone());

    let now_s = crate::crypto::unix_timestamp_ms() / 1_000;
    let id_tok = sign_rs256_jwt(json!({ "alg": "RS256", "kid": "test-kid-1" }), json!({
        "iss": "https://accounts.google.com", "aud": GOOGLE_CID, "sub": "g-sub-lockfree",
        "email": "lockfree@example.com", "email_verified": true, "exp": now_s + 300,
    }));
    let req = make_req(
        HttpMethod::Post,
        "/api/auth/oauth/google/id-token",
        vec![("Origin", "http://localhost:5173".into()), ("x-toonstudio-csrf", "1".into())],
        serde_json::to_vec(&json!({ "idToken": id_tok })).unwrap(),
    );
    let res = dispatch_request(&req, &state);
    assert_eq!(res.status, 200);
    assert_eq!(resp_json(&res)["user"]["email"], json!("lockfree@example.com"));
    assert!(state.auth_extended.find_oauth_subject("google", "g-sub-lockfree").is_some());
}

#[test]
fn auth_providers_aligns_with_oauth_env_and_never_advertises_unavailable_demo() {
    use super::oauth_demo_with_env;
    use super::tests::resp_json;
    use crate::routes::auth::get_providers_with_env;
    use crate::storage_types::AppConfigRecord;

    let (dev_cfg, prod_cfg, storage, state) = (dev_config(), prod_config(), InMemoryStorage::new(), AuthExtendedState::new());
    storage.set_app_config(AppConfigRecord { auth_kakao: true, auth_naver: true, ..AppConfigRecord::default() }).unwrap();

    // 1) Dev mode with app_cfg auth_kakao/auth_naver=true but AUTH_SOCIAL_DEMO_ENABLED unset -> NOT demo (matches demo 503!)
    let empty_env = OAuthEnv::from_map(|_| None);
    let p_off = resp_json(&get_providers_with_env(&dev_cfg, &storage, &empty_env));
    assert_eq!(p_off["kakao"]["mode"], json!("disabled"));
    assert_eq!(p_off["naver"]["mode"], json!("disabled"));
    for prov in ["kakao", "naver"] {
        let r = make_req(HttpMethod::Post, &format!("/api/auth/oauth/{prov}/demo"), vec![], vec![]);
        assert_eq!(oauth_demo_with_env(prov, &r, &dev_cfg, &storage, &state, &empty_env, NOW_MS).err().unwrap().status, 503);
    }

    // 2) Production with AUTH_SOCIAL_DEMO_ENABLED=true -> still disabled (matches demo 503!)
    let demo_env = OAuthEnv::from_map(|k| (k == "AUTH_SOCIAL_DEMO_ENABLED").then(|| "true".into()));
    let p_prod = resp_json(&get_providers_with_env(&prod_cfg, &storage, &demo_env));
    assert_eq!(p_prod["kakao"]["mode"], json!("disabled"));
    assert_eq!(p_prod["naver"]["mode"], json!("disabled"));
    let r_k = make_req(HttpMethod::Post, "/api/auth/oauth/kakao/demo", vec![], vec![]);
    assert_eq!(oauth_demo_with_env("kakao", &r_k, &prod_cfg, &storage, &state, &demo_env, NOW_MS).err().unwrap().status, 503);

    // 3) OAUTH_* aliases + invalid APPLE_PRIVATE_KEY rejected consistently
    let alias_env = OAuthEnv::from_map(|k| match k {
        "OAUTH_GOOGLE_CLIENT_ID" => Some("alias-g-cid".into()),
        "OAUTH_GOOGLE_CLIENT_SECRET" => Some("alias-g-sec".into()),
        "OAUTH_GITHUB_CLIENT_ID" => Some("alias-gh-cid".into()),
        "OAUTH_GITHUB_CLIENT_SECRET" => Some("alias-gh-sec".into()),
        "OAUTH_APPLE_CLIENT_ID" => Some(APPLE_SERVICE_ID.into()),
        "APPLE_TEAM_ID" => Some(APPLE_TEAM_ID.into()),
        "APPLE_KEY_ID" => Some(APPLE_KEY_ID.into()),
        "APPLE_PRIVATE_KEY" => Some("-----BEGIN PRIVATE KEY-----\nnot-valid-der\n-----END PRIVATE KEY-----".into()),
        _ => None,
    });
    let p_alias = resp_json(&get_providers_with_env(&dev_cfg, &storage, &alias_env));
    assert_eq!(p_alias["google"]["mode"], json!("oauth"));
    assert_eq!(p_alias["google"]["clientId"], json!("alias-g-cid"));
    assert_eq!(p_alias["google"]["redirectAvailable"], json!(true));
    assert_eq!(p_alias["github"]["mode"], json!("oauth"));
    assert_eq!(p_alias["apple"]["mode"], json!("disabled"));
    assert_eq!(p_alias["apple"]["redirectAvailable"], json!(false));
}
