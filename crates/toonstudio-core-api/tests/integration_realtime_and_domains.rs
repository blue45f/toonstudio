#![forbid(unsafe_code)]
//! 순수 Rust 확장 도메인(`auth/sso/oauth/password/account-merge`, `commerce`, `creator`) 엔드투엔드 통합 테스트.

mod common;

use common::{base_config, signup_and_login, spawn_server, KeepAliveClient};
use serde_json::json;
use std::collections::BTreeSet;
use toonstudio_core_api::crypto::{base64url_encode, hash_password, hex_encode, random_bytes};
use toonstudio_core_api::realtime::ws::handshake::base64_std_encode;
use toonstudio_core_api::routes::auth_extended_sso::SsoProviderRecord;
use toonstudio_core_api::storage_types::UserRecord;

fn random_test_password() -> String {
    let bytes = random_bytes(16).expect("test password random bytes");
    hex_encode(&bytes)
}

#[test]
fn auth_extended_sso_oauth_password_reset_resend_and_account_merge() {
    let mut cfg = base_config();
    cfg.allow_local_auto_verify_signup = false;
    let (app, handle) = spawn_server(cfg);
    let mut client = KeepAliveClient::connect(handle.addr());
    let hdrs = [
        ("Origin", "http://localhost:5173"),
        ("x-toonstudio-csrf", "1"),
    ];

    let email_a = "verify.user@example.com";
    let pw1 = "initial-strong-pass-11";
    let s1 = client.send(
        "POST",
        "/api/auth/signup",
        &hdrs,
        json!({ "email": email_a, "password": pw1, "name": "작가A" })
            .to_string()
            .as_bytes(),
    );
    assert_eq!(s1.status, 201);
    assert_eq!(s1.json()["verificationRequired"], json!(true));

    assert_eq!(
        client
            .send(
                "POST",
                "/api/auth/email/verification/resend",
                &hdrs,
                json!({ "email": email_a }).to_string().as_bytes()
            )
            .status,
        200
    );
    let verify_tok = app
        .state()
        .auth_extended
        .take_dispatched_token("verify-email", email_a)
        .expect("captured verification token");
    assert_eq!(
        client
            .send(
                "POST",
                "/api/auth/email/verify",
                &hdrs,
                json!({ "token": verify_tok }).to_string().as_bytes()
            )
            .status,
        200
    );

    let login1 = client.send(
        "POST",
        "/api/auth/login",
        &hdrs,
        json!({ "email": email_a, "password": pw1 })
            .to_string()
            .as_bytes(),
    );
    assert_eq!(login1.status, 200);
    let cookie_old = login1.session_cookie_pair().unwrap();

    assert_eq!(
        client
            .send(
                "POST",
                "/api/auth/password/reset/request",
                &hdrs,
                json!({ "email": email_a }).to_string().as_bytes()
            )
            .status,
        200
    );
    let reset_tok = app
        .state()
        .auth_extended
        .take_dispatched_token("reset-password", email_a)
        .expect("captured reset token");
    let missing_pw = client.send(
        "POST",
        "/api/auth/password/reset/confirm",
        &hdrs,
        json!({ "token": reset_tok }).to_string().as_bytes(),
    );
    assert_eq!(missing_pw.status, 400);
    let pw2 = random_test_password();
    assert_eq!(
        client
            .send(
                "POST",
                "/api/auth/password/reset/confirm",
                &hdrs,
                json!({ "token": reset_tok, "password": pw2 })
                    .to_string()
                    .as_bytes()
            )
            .status,
        200
    );

    let stale_sess = client.send("GET", "/api/auth/session", &[("Cookie", &cookie_old)], &[]);
    assert_eq!(stale_sess.json()["authenticated"], json!(false));
    assert_eq!(
        client
            .send(
                "POST",
                "/api/auth/login",
                &hdrs,
                json!({ "email": email_a, "password": pw1 })
                    .to_string()
                    .as_bytes()
            )
            .status,
        401
    );
    let login2 = client.send(
        "POST",
        "/api/auth/login",
        &hdrs,
        json!({ "email": email_a, "password": pw2 })
            .to_string()
            .as_bytes(),
    );
    assert_eq!(login2.status, 200);
    let cookie_a = login2.session_cookie_pair().unwrap();

    let jwt_payload = base64url_encode(
        r#"{"sub":"g-sub-999","email":"merge.source@example.com","name":"소스계정"}"#.as_bytes(),
    );
    let id_token = format!("eyJhbGciOiJub25lIn0.{jwt_payload}.sig");
    let g_login = client.send(
        "POST",
        "/api/auth/oauth/google/id-token",
        &hdrs,
        json!({ "idToken": id_token }).to_string().as_bytes(),
    );
    assert_eq!(g_login.status, 200);
    let cookie_b = g_login.session_cookie_pair().unwrap();

    let hdrs_b = [
        ("Origin", "http://localhost:5173"),
        ("x-toonstudio-csrf", "1"),
        ("Cookie", &cookie_b),
    ];
    let merge_code_res = client.send("POST", "/api/auth/account-merge/code", &hdrs_b, b"{}");
    assert_eq!(merge_code_res.status, 200);
    let merge_tok = merge_code_res.json()["token"].as_str().unwrap().to_string();

    let hdrs_a = [
        ("Origin", "http://localhost:5173"),
        ("x-toonstudio-csrf", "1"),
        ("Cookie", &cookie_a),
    ];
    assert_eq!(
        client
            .send(
                "POST",
                "/api/auth/account-merge/preview",
                &hdrs_a,
                json!({ "token": merge_tok }).to_string().as_bytes()
            )
            .status,
        200
    );
    assert_eq!(
        client
            .send(
                "POST",
                "/api/auth/account-merge/confirm",
                &hdrs_a,
                json!({ "token": merge_tok }).to_string().as_bytes()
            )
            .status,
        200
    );

    let accts_a = client.send("GET", "/api/auth/accounts", &[("Cookie", &cookie_a)], &[]);
    assert!(accts_a.json()["providers"]
        .as_array()
        .unwrap()
        .contains(&json!("google")));
    assert_eq!(
        client
            .send("GET", "/api/auth/session", &[("Cookie", &cookie_b)], &[])
            .json()["authenticated"],
        json!(false)
    );

    app.state()
        .auth_extended
        .sso
        .insert_provider_for_test(SsoProviderRecord {
            id: "sso-acme".into(),
            organization_id: "org-1".into(),
            protocol: "saml".into(),
            display_name: "ACME SSO".into(),
            domain: "acme.studio".into(),
            enabled: true,
            issuer_url: None,
            authorize_url: Some("https://idp.acme.studio/saml".into()),
            token_url: None,
            client_id: None,
            client_secret: None,
            sso_url: Some("https://idp.acme.studio/saml".into()),
            entity_id: Some("urn:acme:idp".into()),
            certificate_pem: None,
            created_at: "2026-12-16T00:00:00.000Z".into(),
        });
    let disc = client.send(
        "GET",
        "/api/auth/sso/discover?email=alice@acme.studio",
        &[],
        &[],
    );
    assert_eq!(disc.json()["discovered"], json!(true));
    let start = client.send("GET", "/api/auth/sso/sso-acme/start", &[], &[]);
    assert_eq!(start.status, 302);
    let state_cookie = start
        .headers
        .iter()
        .find(|(k, v)| k.eq_ignore_ascii_case("set-cookie") && v.starts_with("ts_sso_state="))
        .unwrap()
        .1
        .split(';')
        .next()
        .unwrap()
        .to_string();
    let state_val = state_cookie.trim_start_matches("ts_sso_state=");
    let saml_b64 = base64_std_encode(
        b"<Response><Assertion><NameID>alice@acme.studio</NameID></Assertion></Response>",
    );
    let form_body = format!(
        "SAMLResponse={}&RelayState={}",
        toonstudio_core_api::http_types::percent_encode_component(&saml_b64),
        toonstudio_core_api::http_types::percent_encode_component(state_val),
    );
    let saml_cb = client.send(
        "POST",
        "/api/auth/sso/sso-acme/callback",
        &[
            ("Content-Type", "application/x-www-form-urlencoded"),
            ("Cookie", &state_cookie),
        ],
        form_body.as_bytes(),
    );
    assert_eq!(saml_cb.status, 302);
    assert!(saml_cb.session_cookie_pair().is_some());

    handle.shutdown();
}

#[test]
fn commerce_checkout_idempotency_amount_mismatch_webhook_and_admin_ops() {
    let (app, handle) = spawn_server(base_config());
    let mut client = KeepAliveClient::connect(handle.addr());

    let admin_password = random_test_password();
    let admin = UserRecord {
        id: "usr_admin_commerce".into(),
        email: "admin-commerce@example.com".into(),
        name: Some("관리자".into()),
        image: None,
        avatar: "#1F4435".into(),
        role: "admin".into(),
        password_hash: Some(hash_password(&admin_password).unwrap()),
        email_verified_at: Some("2026-12-16T00:00:00.000Z".into()),
        status: "active".into(),
        session_version: 1,
        linked_providers: BTreeSet::new(),
        created_at: "2026-12-16T00:00:00.000Z".into(),
        bio: None,
        creator_role_profile: None,
        region_settings: None,
        deleted_at: None,
    };
    app.state().storage.create_user(admin).unwrap();

    let hdrs_base = [
        ("Origin", "http://localhost:5173"),
        ("x-toonstudio-csrf", "1"),
    ];
    let admin_login = client.send(
        "POST",
        "/api/auth/login",
        &hdrs_base,
        json!({ "email": "admin-commerce@example.com", "password": admin_password })
            .to_string()
            .as_bytes(),
    );
    let admin_cookie = admin_login.session_cookie_pair().unwrap();
    let admin_hdrs = [
        ("Origin", "http://localhost:5173"),
        ("x-toonstudio-csrf", "1"),
        ("Cookie", &admin_cookie),
    ];

    assert_eq!(
        client
            .send(
                "PATCH",
                "/api/admin/commerce/settings",
                &admin_hdrs,
                json!({ "monetizationEnabled": true, "billingMode": "paid" })
                    .to_string()
                    .as_bytes()
            )
            .status,
        200
    );
    assert_eq!(
        client
            .send(
                "PATCH",
                "/api/admin/commerce/market/title-77/price",
                &admin_hdrs,
                json!({ "priceKrw": 1200, "purchasable": true })
                    .to_string()
                    .as_bytes()
            )
            .status,
        200
    );

    assert_eq!(
        client.send("GET", "/api/commerce/config", &[], &[]).json()["monetizationEnabled"],
        json!(true)
    );
    assert_eq!(
        client
            .send("GET", "/api/commerce/market/title-77/quote", &[], &[])
            .json()["priceKrw"],
        json!(1200)
    );

    let (buyer_cookie, _) = signup_and_login(&mut client, "buyer@example.com");
    let buyer_hdrs = [
        ("Origin", "http://localhost:5173"),
        ("x-toonstudio-csrf", "1"),
        ("Cookie", &buyer_cookie),
        ("Idempotency-Key", "order-key-1"),
    ];
    let ord1 = client.send(
        "POST",
        "/api/commerce/market/title-77/orders",
        &buyer_hdrs,
        b"{}",
    );
    assert_eq!(ord1.status, 201);
    let order_id = ord1.json()["orderId"].as_str().unwrap().to_string();
    let mock_payment_key = ord1.json()["mockPaymentKey"].as_str().unwrap().to_string();

    let ord2 = client.send(
        "POST",
        "/api/commerce/market/title-77/orders",
        &buyer_hdrs,
        b"{}",
    );
    assert_eq!(ord2.status, 201);
    assert_eq!(ord2.json()["orderId"], json!(order_id));

    let bad_confirm = client.send(
        "POST",
        "/api/commerce/confirm",
        &buyer_hdrs,
        json!({ "orderId": order_id, "paymentKey": "pk-1", "amount": 100 })
            .to_string()
            .as_bytes(),
    );
    assert_eq!(bad_confirm.status, 400);
    assert_eq!(bad_confirm.json()["code"], json!("AMOUNT_MISMATCH"));

    let ok_confirm = client.send(
        "POST",
        "/api/commerce/confirm",
        &buyer_hdrs,
        json!({ "orderId": order_id, "paymentKey": mock_payment_key, "amount": 1200 })
            .to_string()
            .as_bytes(),
    );
    assert_eq!(ok_confirm.status, 200);
    assert_eq!(ok_confirm.json()["order"]["status"], json!("DONE"));

    let orders_after = client.send(
        "GET",
        "/api/commerce/orders",
        &[("Cookie", &buyer_cookie)],
        &[],
    );
    assert_eq!(
        orders_after.json()["entitlements"]
            .as_array()
            .unwrap()
            .len(),
        1
    );

    let webhook = client.send(
        "POST",
        "/api/commerce/webhooks/toss",
        &[("Origin", "http://localhost:5173")],
        json!({ "data": { "orderId": order_id, "status": "CANCELED" } })
            .to_string()
            .as_bytes(),
    );
    assert_eq!(webhook.status, 400); // 외부 웹훅으로 모의 결제를 취소할 수는 없다.
    assert_eq!(
        client
            .send(
                "POST",
                &format!("/api/admin/commerce/orders/{order_id}/cancel"),
                &admin_hdrs,
                b"{}"
            )
            .status,
        200
    );
    let orders_revoked = client.send(
        "GET",
        "/api/commerce/orders",
        &[("Cookie", &buyer_cookie)],
        &[],
    );
    assert!(orders_revoked.json()["entitlements"]
        .as_array()
        .unwrap()
        .is_empty());

    handle.shutdown();
}

#[test]
fn creator_studio_works_revisions_teams_assets_series_challenges_and_fallbacks() {
    let (_app, handle) = spawn_server(base_config());
    let mut client = KeepAliveClient::connect(handle.addr());
    let (cookie_a, uid_a) = signup_and_login(&mut client, "creator-a@example.com");
    let (cookie_b, uid_b) = signup_and_login(&mut client, "creator-b@example.com");
    let hdr_a = [
        ("Origin", "http://localhost:5173"),
        ("x-toonstudio-csrf", "1"),
        ("Cookie", &cookie_a),
    ];
    let hdr_b = [
        ("Origin", "http://localhost:5173"),
        ("x-toonstudio-csrf", "1"),
        ("Cookie", &cookie_b),
    ];

    let ser = client.send(
        "POST",
        "/api/creator/series",
        &hdr_a,
        json!({ "title": "북극성 연대기" }).to_string().as_bytes(),
    );
    assert_eq!(ser.status, 201);
    let series_id = ser.json()["series"]["id"].as_str().unwrap().to_string();

    let wrk = client.send(
        "POST",
        "/api/creator/works",
        &hdr_a,
        json!({ "title": "1화 초안", "seriesId": series_id, "visibility": "private" })
            .to_string()
            .as_bytes(),
    );
    assert_eq!(wrk.status, 201);
    let work_id = wrk.json()["work"]["id"].as_str().unwrap().to_string();

    let upd = client.send(
        "PATCH",
        &format!("/api/creator/works/{work_id}"),
        &hdr_a,
        json!({ "title": "1화 수정본" }).to_string().as_bytes(),
    );
    assert_eq!(upd.json()["work"]["currentRevision"], json!(2));

    assert_eq!(
        client
            .send(
                "POST",
                &format!("/api/creator/works/{work_id}/revisions/1/restore"),
                &hdr_a,
                json!({ "baseRevision": 1 }).to_string().as_bytes()
            )
            .status,
        409
    );
    let restore_ok = client.send(
        "POST",
        &format!("/api/creator/works/{work_id}/revisions/1/restore"),
        &hdr_a,
        json!({ "baseRevision": 2 }).to_string().as_bytes(),
    );
    assert_eq!(restore_ok.json()["work"]["currentRevision"], json!(3));

    let room = client.send(
        "POST",
        "/api/creator/draft-collaboration/rooms",
        &hdr_a,
        json!({ "workId": work_id }).to_string().as_bytes(),
    );
    let room_id = room.json()["roomId"].as_str().unwrap().to_string();
    assert_eq!(
        client
            .send(
                "POST",
                &format!("/api/creator/draft-collaboration/rooms/{room_id}/promote"),
                &hdr_a,
                b"{}"
            )
            .json()["revision"],
        json!(4)
    );

    assert_eq!(
        client
            .send(
                "POST",
                &format!("/api/creator/works/{work_id}/team"),
                &hdr_a,
                json!({ "userId": uid_b, "role": "editor" })
                    .to_string()
                    .as_bytes()
            )
            .status,
        201
    );
    assert_eq!(
        client
            .send(
                "GET",
                "/api/creator/team/invitations",
                &[("Cookie", &cookie_b)],
                &[]
            )
            .json()["invitations"]
            .as_array()
            .unwrap()
            .len(),
        1
    );
    assert_eq!(
        client
            .send(
                "POST",
                &format!("/api/creator/works/{work_id}/team/invitations/respond"),
                &hdr_b,
                json!({ "decision": "accept" }).to_string().as_bytes()
            )
            .status,
        200
    );
    assert_eq!(
        client
            .send(
                "PATCH",
                &format!("/api/creator/works/{work_id}/team/document"),
                &hdr_b,
                json!({ "document": { "script": "장면 1" } })
                    .to_string()
                    .as_bytes()
            )
            .json()["version"],
        json!(1)
    );

    let asset = client.send(
        "POST",
        "/api/creator/assets",
        &hdr_a,
        json!({ "name": "검 브러시", "category": "brush" })
            .to_string()
            .as_bytes(),
    );
    assert_eq!(asset.status, 201);
    assert_eq!(
        client
            .send("GET", "/api/creator/challenges", &[], &[])
            .json()["challenges"]
            .as_array()
            .unwrap()
            .len(),
        2
    );

    let rel = client.send(
        "POST",
        &format!("/api/creator/works/{work_id}/releases"),
        &hdr_a,
        b"{}",
    );
    let rel_id = rel.json()["release"]["id"].as_str().unwrap().to_string();
    assert_eq!(
        client
            .send(
                "POST",
                &format!("/api/creator/works/{work_id}/releases/{rel_id}/publish"),
                &hdr_a,
                b"{}"
            )
            .json()["release"]["status"],
        json!("published")
    );
    assert_eq!(
        client
            .send(
                "POST",
                &format!("/api/creator/users/{uid_a}/follow"),
                &hdr_b,
                b"{}"
            )
            .json()["following"],
        json!(true)
    );
    assert_eq!(
        client
            .send(
                "GET",
                "/api/creator/feed/following",
                &[("Cookie", &cookie_b)],
                &[]
            )
            .json()["works"]
            .as_array()
            .unwrap()
            .len(),
        1
    );

    assert_eq!(
        client
            .send("GET", "/api/creator/dashboard", &[], &[])
            .json()["code"],
        json!("NOT_MIGRATED_YET")
    );
    assert_eq!(
        client
            .send("GET", "/api/auth/oauth/google", &[], &[])
            .json()["code"],
        json!("NOT_MIGRATED_YET")
    );

    handle.shutdown();
}

#[test]
fn marketplace_paid_toss_orders_require_verified_provider_and_cancel_cannot_restore_access() {
    use std::sync::{Arc, Mutex};
    use toonstudio_core_api::outbound_http::{
        OutboundError, OutboundHttpClient, OutboundRequest, OutboundResponse,
    };
    use toonstudio_core_api::storage_types::AppConfigRecord;
    use toonstudio_core_api::{routes::commerce_payment_provider::Settings, CoreApiApp};
    #[derive(Default)]
    struct FakeToss {
        // supply exact provider identity/status or deliberate mismatch, never perform network I/O.
        response: Mutex<Option<serde_json::Value>>,
        requests: Mutex<Vec<(String, String)>>,
    }
    impl OutboundHttpClient for FakeToss {
        fn execute(&self, req: &OutboundRequest) -> Result<OutboundResponse, OutboundError> {
            assert!(req
                .url
                .starts_with("https://api.tosspayments.com/v1/payments/"));
            self.requests
                .lock()
                .unwrap()
                .push((req.method.clone(), req.url.clone()));
            let response = self
                .response
                .lock()
                .unwrap()
                .clone()
                .ok_or(OutboundError::Network)?;
            Ok(OutboundResponse {
                status: 200,
                headers: vec![],
                body: response.to_string().into(),
            })
        }
    }
    let fake = Arc::new(FakeToss::default());
    let mut cfg = base_config();
    cfg.commerce_payment = Settings::from_env(|key| match key {
        "TOSS_PAYMENTS_CLIENT_KEY" => Some("test_ck_fixture".into()),
        "TOSS_PAYMENTS_SECRET_KEY" => Some("test_sk_fixture".into()),
        "COMMERCE_PAYMENTS_ENABLED" => Some("true".into()),
        _ => None,
    });
    let app = CoreApiApp::with_outbound(cfg, fake.clone());
    app.state()
        .storage
        .set_app_config(AppConfigRecord {
            monetization_enabled: true,
            billing_mode: "paid".into(),
            ..Default::default()
        })
        .unwrap();
    let server = app.spawn_ephemeral().unwrap();
    let mut client = KeepAliveClient::connect(server.addr());
    let (buyer_cookie, _) = signup_and_login(&mut client, "toss-market-fixture@example.test");
    let (other_cookie, _) = signup_and_login(&mut client, "toss-other-fixture@example.test");
    let buyer = [
        ("Origin", "http://localhost:5173"),
        ("x-toonstudio-csrf", "1"),
        ("Cookie", buyer_cookie.as_str()),
    ];
    let other = [
        ("Origin", "http://localhost:5173"),
        ("x-toonstudio-csrf", "1"),
        ("Cookie", other_cookie.as_str()),
    ];
    let catalog: serde_json::Value = serde_json::from_str(include_str!(
        "../src/routes/creator_marketplace/starter_catalog.json"
    ))
    .unwrap();
    let release = catalog.as_array().unwrap()[0]["id"].as_str().unwrap();
    let quote_path = format!("/api/commerce/market/{release}/quote");
    let order_path = format!("/api/commerce/market/{release}/orders");
    let acquire_path = format!("/api/creator/marketplace/library/acquisitions/{release}");
    assert_eq!(
        client.send("GET", &quote_path, &buyer, &[]).json()["amount"],
        json!(300)
    );
    assert_eq!(
        client.send("POST", &acquire_path, &buyer, b"{}").status,
        402
    );
    assert_eq!(client.send("POST", &order_path, &buyer, b"{}").status, 400);
    let order = client.send(
        "POST",
        &order_path,
        &buyer,
        json!({"requestId":"fixture-original","acceptedTerms":true,"amount":1,"userId":"other"})
            .to_string()
            .as_bytes(),
    );
    assert_eq!(order.status, 201, "{}", order.text());
    let id = order.json()["orderId"].as_str().unwrap().to_string();
    assert_eq!(order.json()["amount"], json!(300));
    assert_eq!(
        client
            .send(
                "POST",
                &order_path,
                &buyer,
                json!({"requestId":"fixture-duplicate","acceptedTerms":true})
                    .to_string()
                    .as_bytes()
            )
            .status,
        409
    );
    let confirm =
        |key: &str, amount: u64| json!({"orderId":id,"paymentKey":key,"amount":amount}).to_string();
    assert_eq!(
        client
            .send(
                "POST",
                "/api/commerce/confirm",
                &other,
                confirm("sample-payment-key", 300).as_bytes()
            )
            .status,
        403
    );
    assert_eq!(
        client
            .send(
                "POST",
                "/api/commerce/confirm",
                &buyer,
                confirm("sample-payment-key", 1).as_bytes()
            )
            .status,
        400
    );
    assert!(fake.requests.lock().unwrap().is_empty());
    // 공급자가 응답하지 않거나 주문 금액이 다르면 DONE/entitlement를 만들지 않는다.
    assert_eq!(
        client
            .send(
                "POST",
                "/api/commerce/confirm",
                &buyer,
                confirm("sample-payment-key", 300).as_bytes()
            )
            .status,
        503
    );
    assert_eq!(
        client.send("POST", &acquire_path, &buyer, b"{}").status,
        402
    );
    let payment = |status: &str, total: u64, balance: u64| json!({"orderId":id,"paymentKey":"sample-payment-key","currency":"KRW","totalAmount":total,"balanceAmount":balance,"status":status,"method":"카드"});
    *fake.response.lock().unwrap() = Some(payment("DONE", 1, 1));
    assert_eq!(
        client
            .send(
                "POST",
                "/api/commerce/confirm",
                &buyer,
                confirm("sample-payment-key", 300).as_bytes()
            )
            .status,
        503
    );
    assert!(client
        .send("GET", "/api/commerce/orders", &buyer, &[])
        .json()["entitlements"]
        .as_array()
        .unwrap()
        .is_empty());
    *fake.response.lock().unwrap() = Some(payment("DONE", 300, 300));
    assert_eq!(
        client
            .send(
                "POST",
                "/api/commerce/confirm",
                &buyer,
                confirm("sample-payment-key", 300).as_bytes()
            )
            .json()["status"],
        json!("DONE")
    );
    assert_eq!(
        client.send("POST", &acquire_path, &buyer, b"{}").status,
        200
    );
    assert_eq!(
        client.send("POST", &acquire_path, &other, b"{}").status,
        402
    );
    assert_eq!(
        client
            .send(
                "POST",
                "/api/commerce/confirm",
                &buyer,
                confirm("wrong-key", 300).as_bytes()
            )
            .status,
        400
    );
    // 위조된 취소 상태는 공급자 조회가 DONE인 동안 권리를 빼앗지 않는다.
    let webhook = |status: &str| {
        json!({"data":{"orderId":id,"paymentKey":"sample-payment-key","status":status}}).to_string()
    };
    assert_eq!(
        client
            .send(
                "POST",
                "/api/commerce/webhooks/toss",
                &[("Origin", "http://localhost:5173")],
                webhook("CANCELED").as_bytes()
            )
            .status,
        200
    );
    assert_eq!(
        client.send("POST", &acquire_path, &buyer, b"{}").status,
        200
    );
    *fake.response.lock().unwrap() = Some(payment("CANCELED", 300, 0));
    assert_eq!(
        client
            .send(
                "POST",
                "/api/commerce/webhooks/toss",
                &[("Origin", "http://localhost:5173")],
                webhook("DONE").as_bytes()
            )
            .status,
        200
    );
    assert_eq!(
        client.send("POST", &acquire_path, &buyer, b"{}").status,
        402
    );
    assert_eq!(
        client.send("GET", &quote_path, &buyer, &[]).json()["checkoutRequired"],
        json!(true)
    );
    *fake.response.lock().unwrap() = Some(payment("DONE", 300, 300));
    assert_eq!(
        client
            .send(
                "POST",
                "/api/commerce/webhooks/toss",
                &[("Origin", "http://localhost:5173")],
                webhook("DONE").as_bytes()
            )
            .status,
        409
    );
    assert_eq!(
        client.send("POST", &acquire_path, &buyer, b"{}").status,
        402
    );
    assert_eq!(
        client
            .send(
                "POST",
                &order_path,
                &buyer,
                json!({"requestId":"fixture-repurchase","acceptedTerms":true})
                    .to_string()
                    .as_bytes()
            )
            .status,
        201
    );
    server.shutdown();
}
