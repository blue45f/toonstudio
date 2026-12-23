#![forbid(unsafe_code)]
//! 실제 HTTP 및 격리 공급자 mock 마켓 결제 검증.

mod common;
use common::{base_config, signup_and_login, KeepAliveClient};
use serde_json::json;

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
    // Authenticated but older provider states cannot regress a verified payment.
    for (state, balance) in [("READY", 300), ("ABORTED", 0)] {
        *fake.response.lock().unwrap() = Some(payment(state, 300, balance));
        let stale = client.send(
            "POST",
            "/api/commerce/webhooks/toss",
            &[("Origin", "http://localhost:5173")],
            webhook(state).as_bytes(),
        );
        assert_eq!(stale.status, 409);
        assert_eq!(stale.json()["code"], "ORDER_STATE_REGRESSION");
        assert_eq!(
            client
                .send("GET", "/api/commerce/orders", &buyer, &[])
                .json()["orders"][0]["status"],
            "DONE"
        );
        assert_eq!(
            client.send("POST", &acquire_path, &buyer, b"{}").status,
            200
        );
    }
    *fake.response.lock().unwrap() = Some(payment("PARTIAL_CANCELED", 300, 200));
    assert_eq!(
        client
            .send(
                "POST",
                "/api/commerce/webhooks/toss",
                &[("Origin", "http://localhost:5173")],
                webhook("PARTIAL_CANCELED").as_bytes()
            )
            .status,
        200
    );
    for (state, balance) in [("DONE", 300), ("PARTIAL_CANCELED", 250)] {
        *fake.response.lock().unwrap() = Some(payment(state, 300, balance));
        let stale = client.send(
            "POST",
            "/api/commerce/webhooks/toss",
            &[("Origin", "http://localhost:5173")],
            webhook(state).as_bytes(),
        );
        assert_eq!(stale.status, 409);
        assert_eq!(stale.json()["code"], "ORDER_STATE_REGRESSION");
        let order = client
            .send("GET", "/api/commerce/orders", &buyer, &[])
            .json()["orders"][0]
            .clone();
        assert_eq!(order["status"], "PARTIAL_CANCELED");
        assert_eq!(order["balanceAmount"], 200);
    }
    *fake.response.lock().unwrap() = Some(payment("PARTIAL_CANCELED", 300, 100));
    assert_eq!(
        client
            .send(
                "POST",
                "/api/commerce/webhooks/toss",
                &[("Origin", "http://localhost:5173")],
                webhook("PARTIAL_CANCELED").as_bytes()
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
