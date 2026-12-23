#![forbid(unsafe_code)]
//! 마켓 결제 정합성·운영 전환 안전 경계.

use super::*;

#[test]
fn credit_market_settles_per_buyer_and_restores_failed_memory_transaction() {
    use crate::routes::membership_wallet::GrantLotInput;
    let (state, _, _) = setup_starter_env();
    let buyer_a = "11111111-1111-4111-8111-111111111111";
    let buyer_b = "22222222-2222-4222-8222-222222222222";
    let mut starters = starter_records().values();
    let first = starters.next().unwrap();
    let second = starters.next().unwrap();
    let third = starters.next().unwrap();
    state
        .storage
        .set_app_config(crate::storage_types::AppConfigRecord {
            monetization_enabled: true,
            billing_mode: "paid".into(),
            ..Default::default()
        })
        .unwrap();
    let now = crate::crypto::unix_timestamp_ms();
    {
        let mut d = state.membership_wallet.lock().unwrap();
        d.paid_operations_enabled = true;
        for user_id in [buyer_a, buyer_b] {
            d.grant_lot(
                GrantLotInput {
                    user_id,
                    asset: "studio_credit",
                    amount: 500,
                    source: "purchase",
                    source_key: "fixture-topup",
                    source_ref: None,
                    expires_at_ms: None,
                    reason: "격리 테스트",
                    metadata: json!({}),
                    entry_type: None,
                },
                now,
            );
        }
    }
    let pay = |user: &str, release: &str, request: &str| {
        crate::routes::membership_wallet::handle(
            &state,
            &state.membership_wallet,
            &make_req(
                HttpMethod::Post,
                "/api/membership/marketplace/credit-payment",
                vec![],
                Some(json!({"releaseId":release,"requestId":request})),
            ),
            &user_ctx(user),
        )
    };
    let a = pay(buyer_a, &first.id, "same-request-key")
        .expect("first buyer")
        .unwrap();
    let b = pay(buyer_b, &first.id, "same-request-key")
        .expect("second buyer")
        .unwrap();
    assert_eq!(a.status, 201);
    assert_eq!(b.status, 201);
    assert_ne!(
        body_json(&a)["buyerPaymentId"],
        body_json(&b)["buyerPaymentId"]
    );
    let after_both = state.membership_wallet.lock().unwrap().clone();
    assert_eq!(
        after_both.balance_json(&first.publisher_id, "studio_credit", now)["available"],
        json!(48)
    );
    assert_eq!(
        after_both
            .entitlements
            .iter()
            .filter(|e| e.product_type == "market-resource")
            .count(),
        2
    );
    assert_eq!(
        pay(buyer_a, &first.id, "same-request-key")
            .expect_api_err("no duplicate charge")
            .status,
        409
    );
    assert_eq!(*state.membership_wallet.lock().unwrap(), after_both);

    // 다른 기능의 예약 키를 미리 생성해도 더 큰 마켓 가격을 대신 확정할 수 없다.
    {
        let mut d = state.membership_wallet.lock().unwrap();
        d.reserve_studio_credits(
            buyer_a,
            None,
            "ai.text.generate",
            1,
            "marketplace-credit:wrong-feature",
            json!({}),
            now,
        )
        .unwrap();
    }
    let before_mismatch = state.membership_wallet.lock().unwrap().clone();
    assert_eq!(
        pay(buyer_a, &second.id, "wrong-feature")
            .expect_api_err("reservation mismatch")
            .body["code"],
        json!("marketplace_request_mismatch")
    );
    assert_eq!(*state.membership_wallet.lock().unwrap(), before_mismatch);

    // 이미 같은 예약 ID 판매자 적립이 존재하는 비정상 상태에서는 추가 차감·권한 부여를 하지 않는다.
    {
        let mut d = state.membership_wallet.lock().unwrap();
        let reservation = d
            .reserve_studio_credits(
                buyer_a,
                None,
                "market.purchase",
                30,
                "marketplace-credit:collision",
                json!({ "releaseId": third.id, "marketplaceRequestId": "collision" }),
                now,
            )
            .unwrap();
        let key = format!("marketplace-credit-sale:{}", reservation.id);
        d.grant_lot(
            GrantLotInput {
                user_id: &third.publisher_id,
                asset: "studio_credit",
                amount: 24,
                source: "marketplace",
                source_key: &key,
                source_ref: None,
                expires_at_ms: None,
                reason: "격리 충돌 fixture",
                metadata: json!({}),
                entry_type: None,
            },
            now,
        );
    }
    let before_failure = state.membership_wallet.lock().unwrap().clone();
    assert_eq!(
        pay(buyer_a, &third.id, "collision")
            .expect_api_err("seller settlement collision")
            .body["code"],
        json!("marketplace_seller_credit_failed")
    );
    assert_eq!(*state.membership_wallet.lock().unwrap(), before_failure);
}

#[test]
fn production_native_checkout_blocks_new_paid_orders_but_keeps_free_and_existing_access() {
    let (mut state, _, _) = setup_starter_env();
    let buyer = "22222222-2222-4222-8222-222222222222";
    let mut starters = starter_records().values();
    let existing = starters.next().unwrap();
    let free = starters.next().unwrap();
    let paid = starters.next().unwrap();
    let pending = starters.next().unwrap();
    let set_paid = |state: &CoreState, paid: bool| {
        state
            .storage
            .set_app_config(crate::storage_types::AppConfigRecord {
                monetization_enabled: paid,
                billing_mode: if paid { "paid" } else { "free" }.into(),
                ..Default::default()
            })
            .unwrap();
    };
    let acquire = |state: &CoreState, id: &str| {
        handle(
            state,
            &state.creator_marketplace,
            &state.creator_marketplace_attachments,
            &make_req(
                HttpMethod::Post,
                &format!("/api/creator/marketplace/library/acquisitions/{id}"),
                vec![],
                None,
            ),
            &user_ctx(buyer),
        )
    };
    let order = |state: &CoreState, id: &str, key: &str| {
        crate::routes::commerce::handle_with_core(
            state,
            &make_req(
                HttpMethod::Post,
                &format!("/api/commerce/market/{id}/orders"),
                vec![],
                Some(json!({"requestId":key,"acceptedTerms":true})),
            ),
            &user_ctx(buyer),
        )
    };
    // 합성 live 키와 완전 격리된 outbound mock으로 기존 주문 승인·취소를 검증한다.
    use crate::outbound_http::{
        OutboundError, OutboundHttpClient, OutboundRequest, OutboundResponse,
    };
    #[derive(Default)]
    struct FixtureProvider(Mutex<serde_json::Value>, Mutex<Vec<(String, String)>>);
    impl OutboundHttpClient for FixtureProvider {
        fn execute(&self, request: &OutboundRequest) -> Result<OutboundResponse, OutboundError> {
            assert!(request
                .url
                .starts_with("https://api.tosspayments.com/v1/payments/"));
            self.1
                .lock()
                .unwrap()
                .push((request.method.clone(), request.url.clone()));
            Ok(OutboundResponse {
                status: 200,
                headers: vec![],
                body: self.0.lock().unwrap().to_string().into(),
            })
        }
    }
    let provider = Arc::new(FixtureProvider::default());
    state = state.with_outbound(provider.clone());
    state.config.commerce_payment =
        crate::routes::commerce_payment_provider::Settings::from_env(|key| match key {
            "TOSS_PAYMENTS_CLIENT_KEY" => Some("live_ck_fixture".into()),
            "TOSS_PAYMENTS_SECRET_KEY" => Some("live_sk_fixture".into()),
            "COMMERCE_PAYMENTS_ENABLED" | "PRODUCTION_TOSS_ALLOW_LIVE" => Some("true".into()),
            "PRODUCTION_INTEGRATION_COST_POLICY" => Some("explicit-cost-enabled".into()),
            _ => None,
        });
    set_paid(&state, true);
    let o = body_json(
        &order(&state, &existing.id, "existing-order")
            .unwrap()
            .unwrap(),
    );
    let fixture_key = "fixture-payment-key";
    let mut result = json!({"orderId":o["orderId"],"paymentKey":fixture_key,
        "totalAmount":300,"balanceAmount":300,"status":"DONE","currency":"KRW"});
    *provider.0.lock().unwrap() = result.clone();
    crate::routes::commerce::handle_with_core(
        &state,
        &make_req(
            HttpMethod::Post,
            "/api/commerce/confirm",
            vec![],
            Some(json!({"orderId":o["orderId"],"paymentKey":fixture_key,"amount":300})),
        ),
        &user_ctx(buyer),
    )
    .unwrap();
    let pending_order = body_json(
        &order(&state, &pending.id, "pending-before-production")
            .unwrap()
            .unwrap(),
    );
    state
        .membership_wallet
        .lock()
        .unwrap()
        .paid_operations_enabled = true;
    state.config.node_env = "production".into();
    let cfg = body_json(
        &crate::routes::commerce::handle_with_core(
            &state,
            &make_req(HttpMethod::Get, "/api/commerce/config", vec![], None),
            &anon_ctx(),
        )
        .unwrap()
        .unwrap(),
    );
    assert_eq!(cfg["checkoutEnabled"], false);
    assert!(cfg["clientKey"].is_null());
    assert_eq!(
        cfg["disabledReason"],
        "commerce_native_purchase_unavailable"
    );
    let bad =
        order(&state, &paid.id, "new-paid").expect_api_err("production paid card unavailable");
    assert_eq!(bad.status, 503);
    let denied = crate::routes::membership_wallet::handle(
        &state,
        &state.membership_wallet,
        &make_req(
            HttpMethod::Post,
            "/api/membership/marketplace/credit-payment",
            vec![],
            Some(json!({"releaseId":paid.id,"requestId":"new-credit"})),
        ),
        &user_ctx(buyer),
    )
    .expect_api_err("production paid credit unavailable");
    assert_eq!(denied.status, 503);
    let old_order = body_json(
        &crate::routes::commerce::handle_with_core(
            &state,
            &make_req(HttpMethod::Get, "/api/commerce/orders", vec![], None),
            &user_ctx(buyer),
        )
        .unwrap()
        .unwrap(),
    );
    assert!(old_order["items"]
        .as_array()
        .unwrap()
        .iter()
        .any(|item| item["orderId"] == o["orderId"]));
    assert_eq!(acquire(&state, &existing.id).unwrap().unwrap().status, 200);
    let mut admin = state.storage.find_user_by_id(buyer).unwrap();
    admin.id = "99999999-9999-4999-8999-999999999999".into();
    admin.email = "admin-fixture@example.test".into();
    admin.role = "admin".into();
    let admin_id = admin.id.clone();
    state.storage.create_user(admin).unwrap();
    let pending_id = pending_order["orderId"].as_str().unwrap();
    let pending_cancel_path = format!("/api/admin/commerce/orders/{pending_id}/cancel");
    let before = provider.1.lock().unwrap().len();
    let rejected = crate::routes::commerce::handle_with_core(
        &state,
        &make_req(HttpMethod::Post, &pending_cancel_path, vec![], None),
        &user_ctx(&admin_id),
    )
    .expect_api_err("unverified provider order cannot be locally canceled");
    assert_eq!(rejected.status, 503);
    assert_eq!(provider.1.lock().unwrap().len(), before);
    // Simulate provider success followed by lost response / failed local save:
    // the local order was READY, no key, but the provider had already captured funds.
    *provider.0.lock().unwrap() = json!({"orderId":pending_id,"paymentKey":"pending-key",
        "totalAmount":300,"balanceAmount":300,"status":"DONE","currency":"KRW"});
    let reconciled = body_json(
        &crate::routes::commerce::handle_with_core(
            &state,
            &make_req(
                HttpMethod::Post,
                "/api/commerce/confirm",
                vec![],
                Some(json!({"orderId":pending_id,"paymentKey":"pending-key","amount":300})),
            ),
            &user_ctx(buyer),
        )
        .unwrap()
        .unwrap(),
    );
    assert_eq!(reconciled["status"], "DONE");
    assert_eq!(
        &provider.1.lock().unwrap()[before..],
        &[(
            "GET".to_string(),
            "https://api.tosspayments.com/v1/payments/pending-key".to_string()
        )]
    );
    assert_eq!(acquire(&state, &pending.id).unwrap().unwrap().status, 200);
    result["status"] = json!("CANCELED");
    result["balanceAmount"] = json!(0);
    *provider.0.lock().unwrap() = result;
    let cancel = crate::routes::commerce::handle_with_core(
        &state,
        &make_req(
            HttpMethod::Post,
            &format!(
                "/api/admin/commerce/orders/{}/cancel",
                o["orderId"].as_str().unwrap()
            ),
            vec![],
            None,
        ),
        &user_ctx(&admin_id),
    )
    .unwrap()
    .unwrap();
    assert_eq!(cancel.status, 200);
    assert!(provider
        .1
        .lock()
        .unwrap()
        .iter()
        .any(|(method, url)| method == "POST" && url.ends_with("/cancel")));
    assert_eq!(
        acquire(&state, &existing.id)
            .expect_api_err("cancelled purchase")
            .status,
        402
    );
    set_paid(&state, false);
    assert_eq!(
        acquire(&state, &free.id)
            .expect_api_err("unverified standalone free default cannot authorize new access")
            .status,
        503
    );
    state.commerce.inner.write().unwrap().market_prices.insert(
        free.id.clone(),
        crate::routes::commerce::MarketPriceRule {
            title_id: free.id.clone(),
            price_krw: 0,
            purchasable: true,
        },
    );
    assert_eq!(acquire(&state, &free.id).unwrap().unwrap().status, 200);
}
