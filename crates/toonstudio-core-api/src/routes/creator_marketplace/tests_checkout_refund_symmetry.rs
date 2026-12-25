#![forbid(unsafe_code)]
//! 크레딧 환불·상계·교차 원장 이용권 회수 경계.

use super::*;

#[test]
fn credit_refund_clawback_debt_offset_legacy_block_receipt_cancel_and_verified_purchase() {
    use super::super::commerce_and_projection::load_verified_purchasers;
    use crate::routes::domain_store::Ledger;
    use crate::routes::membership_wallet::GrantLotInput;
    use serde_json::Value;

    let (mut state, _, _) = setup_starter_env();
    let buyer_a = "11111111-1111-4111-8111-111111111111";
    let buyer_b = "22222222-2222-4222-8222-222222222222";
    let admin_id = "99999999-9999-4999-8999-999999999999";
    let mut admin = state.storage.find_user_by_id(buyer_a).unwrap();
    admin.id = admin_id.into();
    admin.email = "admin-credit-refund@example.test".into();
    admin.role = "admin".into();
    state.storage.create_user(admin).unwrap();
    state.config.commerce_payment =
        crate::routes::commerce_payment_provider::Settings::from_env(|k| {
            (k == "COMMERCE_MOCK_PAYMENTS_ENABLED").then(|| "true".into())
        });
    state
        .storage
        .set_app_config(crate::storage_types::AppConfigRecord {
            monetization_enabled: true,
            billing_mode: "paid".into(),
            ..Default::default()
        })
        .unwrap();

    let mut starters = starter_records().values();
    let item1 = starters.next().unwrap();
    let item2 = starters.next().unwrap();
    let now = crate::crypto::unix_timestamp_ms();
    {
        let mut d = state.membership_wallet.lock().unwrap();
        d.paid_operations_enabled = true;
        for uid in [buyer_a, buyer_b] {
            d.grant_lot(
                GrantLotInput {
                    user_id: uid,
                    asset: "studio_credit",
                    amount: 200,
                    source: "purchase",
                    source_key: "topup-refund-test",
                    source_ref: None,
                    expires_at_ms: None,
                    reason: "테스트 충전",
                    metadata: json!({}),
                    entry_type: None,
                },
                now,
            );
        }
    }

    let credit_pay = |uid: &str, release_id: &str, req_id: &str| {
        crate::routes::membership_wallet::handle(
            &state,
            &state.membership_wallet,
            &make_req(
                HttpMethod::Post,
                "/api/membership/marketplace/credit-payment",
                vec![],
                Some(json!({ "releaseId": release_id, "requestId": req_id })),
            ),
            &user_ctx(uid),
        )
    };
    let acquire = |uid: &str, release_id: &str| {
        handle(
            &state,
            &state.creator_marketplace,
            &state.creator_marketplace_attachments,
            &make_req(
                HttpMethod::Post,
                &format!("/api/creator/marketplace/library/acquisitions/{release_id}"),
                vec![],
                None,
            ),
            &user_ctx(uid),
        )
    };
    let call_commerce = |method: HttpMethod, path: &str, uid: &str, body: Option<Value>| {
        crate::routes::commerce::handle_with_core(
            &state,
            &make_req(method, path, vec![], body),
            &user_ctx(uid),
        )
    };

    // 1) buyer_a buys item1 via studio_credit (300 KRW = 30 credits; seller receives 24).
    let pay1 = body_json(
        &credit_pay(buyer_a, &item1.id, "req-refund-1")
            .unwrap()
            .unwrap(),
    );
    let order1_id = pay1["buyerPaymentId"].as_str().unwrap().to_string();
    assert_eq!(pay1["priceCredits"], json!(30));
    assert_eq!(pay1["sellerCredits"], json!(24));

    // Verified purchase includes paid studio_credit buyer immediately.
    let vp_before = load_verified_purchasers(
        &state,
        &item1.publisher_id,
        &item1.package_id,
        &item1.id,
        &[buyer_a.into()],
    );
    assert!(vp_before.contains(buyer_a));

    // Before library acquisition: cancelable=true in GET /api/commerce/orders.
    let my_orders = body_json(
        &call_commerce(HttpMethod::Get, "/api/commerce/orders", buyer_a, None)
            .unwrap()
            .unwrap(),
    );
    let entry1 = my_orders["items"]
        .as_array()
        .unwrap()
        .iter()
        .find(|i| i["orderId"] == order1_id)
        .unwrap();
    assert_eq!(entry1["creditAmount"], json!(30));
    assert_eq!(entry1["refundedCredits"], json!(0));
    assert_eq!(entry1["cancelable"], json!(true));

    // Electronic receipt accessible to owner & admin, forbidden to buyer_b.
    let rcpt = body_json(
        &call_commerce(
            HttpMethod::Get,
            &format!("/api/commerce/orders/{order1_id}/receipt"),
            buyer_a,
            None,
        )
        .unwrap()
        .unwrap(),
    );
    assert_eq!(rcpt["orderId"], json!(order1_id));
    assert_eq!(rcpt["provider"], json!("studio_credit"));
    assert_eq!(rcpt["totalAmount"], json!(300));
    assert_eq!(rcpt["balanceAmount"], json!(300));
    assert_eq!(rcpt["creditAmount"], json!(30));
    assert_eq!(rcpt["refundedCredits"], json!(0));
    assert!(rcpt["cancelReason"].is_null());
    assert_eq!(
        call_commerce(
            HttpMethod::Get,
            &format!("/api/commerce/orders/{order1_id}/receipt"),
            admin_id,
            None
        )
        .unwrap()
        .unwrap()
        .status,
        200
    );
    assert_eq!(
        call_commerce(
            HttpMethod::Get,
            &format!("/api/commerce/orders/{order1_id}/receipt"),
            buyer_b,
            None
        )
        .expect_api_err("other user cannot read receipt")
        .status,
        403
    );

    // 2) Buyer acquires item1 -> cancelable becomes false -> buyer self-cancel returns 409 commerce_order_already_consumed.
    assert_eq!(acquire(buyer_a, &item1.id).unwrap().unwrap().status, 200);
    let my_orders_consumed = body_json(
        &call_commerce(HttpMethod::Get, "/api/commerce/orders", buyer_a, None)
            .unwrap()
            .unwrap(),
    );
    let entry1_after_acq = my_orders_consumed["items"]
        .as_array()
        .unwrap()
        .iter()
        .find(|i| i["orderId"] == order1_id)
        .unwrap();
    assert_eq!(entry1_after_acq["cancelable"], json!(false));
    let self_cancel_err = call_commerce(
        HttpMethod::Post,
        &format!("/api/commerce/orders/{order1_id}/cancel"),
        buyer_a,
        Some(json!({ "reason": "단순 변심" })),
    )
    .expect_api_err("consumed order cannot be self-canceled");
    assert_eq!(self_cancel_err.status, 409);
    assert_eq!(
        self_cancel_err.body["code"],
        json!("commerce_order_already_consumed")
    );

    // 3) Seller spends 10 of their 24 credits (14 left) -> admin refunds order1 -> clawback 14 + shortfall debt 10!
    {
        let mut d = state.membership_wallet.lock().unwrap();
        d.debit_asset(
            &item1.publisher_id,
            "studio_credit",
            10,
            "seller-spend-10",
            "판매자 사용",
            None,
            json!({}),
            now,
        )
        .expect("seller debit");
        assert_eq!(
            d.balance_json(&item1.publisher_id, "studio_credit", now)["available"],
            json!(14)
        );
    }
    let admin_cancel = call_commerce(
        HttpMethod::Post,
        &format!("/api/admin/commerce/orders/{order1_id}/cancel"),
        admin_id,
        Some(json!({ "reason": "관리자 품질 환불" })),
    )
    .unwrap()
    .unwrap();
    assert_eq!(admin_cancel.status, 200);
    let ac_body = body_json(&admin_cancel);
    assert_eq!(ac_body["status"], json!("CANCELED"));
    assert_eq!(ac_body["balanceAmount"], json!(0));
    assert_eq!(ac_body["refundedCredits"], json!(30));
    assert_eq!(ac_body["cancelable"], json!(false));

    // Idempotent second admin cancel does zero double-refund / double-clawback.
    let admin_cancel_2 = call_commerce(
        HttpMethod::Post,
        &format!("/api/admin/commerce/orders/{order1_id}/cancel"),
        admin_id,
        Some(json!({ "reason": "중복 요청" })),
    )
    .unwrap()
    .unwrap();
    assert_eq!(admin_cancel_2.status, 200);

    {
        let d = state.membership_wallet.lock().unwrap();
        assert!(d.valid());
        assert_eq!(
            d.balance_json(buyer_a, "studio_credit", now)["available"],
            json!(700)
        );
        assert_eq!(
            d.balance_json(&item1.publisher_id, "studio_credit", now)["available"],
            json!(0)
        );
        assert_eq!(
            d.seller_credit_debts.get(&item1.publisher_id).copied(),
            Some(10)
        );
        let ref_rec = d.marketplace_credit_refunds.get(&order1_id).unwrap();
        assert_eq!(ref_rec.seller_clawback_credits, 14);
        assert_eq!(ref_rec.seller_shortfall_credits, 10);
        assert!(d.ledger_entries.iter().any(|e| e.entry_type == "clawback"
            && e.delta_available == -14
            && e.reference_key.as_deref() == Some(order1_id.as_str())));
        assert!(d.ledger_entries.iter().any(|e| e.entry_type == "refund"
            && e.delta_available == 30
            && e.reference_key.as_deref() == Some(order1_id.as_str())));
    }

    // Refunded credit buyer CANNOT bypass via has_legacy_library_entitlement (402) and loses verifiedPurchase!
    assert_eq!(
        acquire(buyer_a, &item1.id)
            .expect_api_err("legacy library bypass blocked after credit refund")
            .status,
        402
    );
    assert!(!load_verified_purchasers(
        &state,
        &item1.publisher_id,
        &item1.package_id,
        &item1.id,
        &[buyer_a.into()]
    )
    .contains(buyer_a));

    // Admin list with status=CANCELED includes refunded studio_credit order; receipt shows CANCELED + reason.
    let canceled_list = body_json(
        &call_commerce(
            HttpMethod::Get,
            "/api/admin/commerce/orders?status=CANCELED",
            admin_id,
            None,
        )
        .unwrap()
        .unwrap(),
    );
    assert!(canceled_list["items"]
        .as_array()
        .unwrap()
        .iter()
        .any(|i| i["orderId"] == order1_id
            && i["status"] == "CANCELED"
            && i["refundedCredits"] == 30));
    let rcpt_after = body_json(
        &call_commerce(
            HttpMethod::Get,
            &format!("/api/commerce/orders/{order1_id}/receipt"),
            buyer_a,
            None,
        )
        .unwrap()
        .unwrap(),
    );
    assert_eq!(rcpt_after["status"], json!("CANCELED"));
    assert_eq!(rcpt_after["balanceAmount"], json!(0));
    assert_eq!(rcpt_after["refundedCredits"], json!(30));
    assert_eq!(rcpt_after["cancelReason"], json!("관리자 품질 환불"));

    // 4) Next sale to buyer_b offsets seller's 10 credit debt: 24 - 10 = 14 net credits granted!
    let pay2 = body_json(
        &credit_pay(buyer_b, &item1.id, "req-offset-2")
            .unwrap()
            .unwrap(),
    );
    let order2_id = pay2["buyerPaymentId"].as_str().unwrap().to_string();
    {
        let d = state.membership_wallet.lock().unwrap();
        assert!(d.valid());
        assert_eq!(d.seller_credit_debts.get(&item1.publisher_id), None);
        assert_eq!(
            d.balance_json(&item1.publisher_id, "studio_credit", now)["available"],
            json!(14)
        );
    }

    // 5) buyer_b has NOT acquired item1 -> buyer self-cancel succeeds (200), refunds 30, claws back 14 + re-adds 10 debt!
    let self_cancel_ok = call_commerce(
        HttpMethod::Post,
        &format!("/api/commerce/orders/{order2_id}/cancel"),
        buyer_b,
        Some(json!({ "reason": "미사용 자가 취소" })),
    )
    .unwrap()
    .unwrap();
    assert_eq!(self_cancel_ok.status, 200);
    assert_eq!(body_json(&self_cancel_ok)["status"], json!("CANCELED"));
    {
        let d = state.membership_wallet.lock().unwrap();
        assert_eq!(
            d.balance_json(buyer_b, "studio_credit", now)["available"],
            json!(700)
        );
        assert_eq!(
            d.balance_json(&item1.publisher_id, "studio_credit", now)["available"],
            json!(0)
        );
        assert_eq!(
            d.seller_credit_debts.get(&item1.publisher_id).copied(),
            Some(10)
        );
    }

    // 6) Cross-ledger symmetry: buyer_a buys item2 with mock card AND also has active credit purchase ->
    // canceling card order keeps entitlement alive; canceling credit order afterward revokes it.
    let mock_ord = body_json(
        &call_commerce(
            HttpMethod::Post,
            &format!("/api/commerce/market/{}/orders", item2.id),
            buyer_a,
            Some(json!({ "requestId": "req-mock-sym-1", "acceptedTerms": true })),
        )
        .unwrap()
        .unwrap(),
    );
    let mock_oid = mock_ord["orderId"].as_str().unwrap().to_string();
    let mock_pk = mock_ord["mockPaymentKey"].as_str().unwrap().to_string();
    assert_eq!(
        call_commerce(
            HttpMethod::Post,
            "/api/commerce/confirm",
            buyer_a,
            Some(json!({ "orderId": mock_oid, "paymentKey": mock_pk, "amount": 300 })),
        )
        .unwrap()
        .unwrap()
        .status,
        200
    );
    // Simulate dual active credit purchase for same product_id.
    let dual_res_id = {
        let mut d = state.membership_wallet.lock().unwrap();
        let pid = format!("{}/{}", item2.publisher_id, item2.package_id);
        let res = d
            .reserve_studio_credits(
                buyer_a,
                None,
                "market.purchase",
                30,
                "dual-credit-test",
                json!({ "releaseId": item2.id, "productId": pid, "krwAmount": 300 }),
                now,
            )
            .unwrap();
        let settled = d
            .settle_reservation(&res.id, None, "captured", now)
            .unwrap();
        d.entitlements.push(
            crate::routes::membership_wallet::MarketplaceEntitlementRecord {
                id: crate::crypto::random_uuid_v4(),
                user_id: buyer_a.into(),
                product_type: "market-resource".into(),
                product_id: pid,
                granted_at_ms: now,
                revoked_at_ms: None,
            },
        );
        settled.id
    };
    assert_eq!(
        call_commerce(
            HttpMethod::Post,
            &format!("/api/commerce/orders/{mock_oid}/cancel"),
            buyer_a,
            Some(json!({ "reason": "카드 취소" }))
        )
        .unwrap()
        .unwrap()
        .status,
        200
    );
    // Still entitled via active credit purchase!
    assert_eq!(acquire(buyer_a, &item2.id).unwrap().unwrap().status, 200);
    // Now admin refunds the credit purchase too -> entitlement revoked and legacy bypass blocked!
    assert_eq!(
        call_commerce(
            HttpMethod::Post,
            &format!("/api/admin/commerce/orders/{dual_res_id}/cancel"),
            admin_id,
            None
        )
        .unwrap()
        .unwrap()
        .status,
        200
    );
    assert_eq!(
        acquire(buyer_a, &item2.id)
            .expect_api_err("both canceled -> 402")
            .status,
        402
    );
}

#[test]
fn full_debt_offset_is_idempotent_recovers_on_refund_and_toss_cancel_runs_outside_write_lock() {
    use crate::outbound_http::{
        OutboundError, OutboundHttpClient, OutboundRequest, OutboundResponse,
    };
    use crate::routes::membership_wallet::{
        credit_refund::settle_seller_credit_payout, GrantLotInput,
    };
    use std::sync::atomic::{AtomicBool, Ordering};

    let (mut state, _, _) = setup_starter_env();
    let buyer = "11111111-1111-4111-8111-111111111111";
    let admin_id = "99999999-9999-4999-8999-999999999999";
    let mut admin = state.storage.find_user_by_id(buyer).unwrap();
    admin.id = admin_id.into();
    admin.email = "admin-offset-lock@example.test".into();
    admin.role = "admin".into();
    state.storage.create_user(admin).unwrap();
    state
        .storage
        .set_app_config(crate::storage_types::AppConfigRecord {
            monetization_enabled: true,
            billing_mode: "paid".into(),
            ..Default::default()
        })
        .unwrap();

    let mut starters = starter_records().values();
    let item1 = starters.next().unwrap();
    let item2 = starters.next().unwrap();
    let now = crate::crypto::unix_timestamp_ms();
    {
        let mut d = state.membership_wallet.lock().unwrap();
        d.paid_operations_enabled = true;
        d.grant_lot(
            GrantLotInput {
                user_id: buyer,
                asset: "studio_credit",
                amount: 200,
                source: "purchase",
                source_key: "topup-full-offset",
                source_ref: None,
                expires_at_ms: None,
                reason: "전액 상계 테스트",
                metadata: json!({}),
                entry_type: None,
            },
            now,
        );
        // Seed debt (30) > seller_credits (24) so net == 0 (100% debt-offset, no lot minted).
        d.seller_credit_debts.insert(item1.publisher_id.clone(), 30);
    }

    let pay = body_json(
        &crate::routes::membership_wallet::handle(
            &state,
            &state.membership_wallet,
            &make_req(
                HttpMethod::Post,
                "/api/membership/marketplace/credit-payment",
                vec![],
                Some(json!({ "releaseId": item1.id, "requestId": "req-full-offset-1" })),
            ),
            &user_ctx(buyer),
        )
        .unwrap()
        .unwrap(),
    );
    let order_id = pay["buyerPaymentId"].as_str().unwrap().to_string();
    {
        let mut d = state.membership_wallet.lock().unwrap();
        let sale_key = format!("marketplace-credit-sale:{order_id}");
        assert!(
            !d.lots.iter().any(|l| l.source_key == sale_key),
            "net==0 mints no lot"
        );
        assert_eq!(
            d.seller_credit_debts.get(&item1.publisher_id).copied(),
            Some(6)
        );
        // P2-2: Retrying settle_seller_credit_payout on a 100% debt-offset sale MUST be rejected without double-offsetting!
        let dup_err = settle_seller_credit_payout(
            &mut d,
            &item1.publisher_id,
            &order_id,
            &item1.id,
            buyer,
            "req-full-offset-1",
            30,
            24,
            6,
            now,
        )
        .expect_err("100% debt-offset payout must be idempotent");
        assert_eq!(
            dup_err.body["code"],
            json!("marketplace_seller_credit_failed")
        );
        assert_eq!(
            d.seller_credit_debts.get(&item1.publisher_id).copied(),
            Some(6)
        );
    }

    // P2-2: Refunding the 100% debt-offset order recovers seller_id + original sellerCredits (24) from debt-offset entry!
    let cancel_res = crate::routes::commerce::handle_with_core(
        &state,
        &make_req(
            HttpMethod::Post,
            &format!("/api/admin/commerce/orders/{order_id}/cancel"),
            vec![],
            Some(json!({ "reason": "전액 상계 환불" })),
        ),
        &user_ctx(admin_id),
    )
    .unwrap()
    .unwrap();
    assert_eq!(cancel_res.status, 200);
    {
        let d = state.membership_wallet.lock().unwrap();
        assert_eq!(
            d.seller_credit_debts.get(&item1.publisher_id).copied(),
            Some(30)
        );
        let ref_rec = d.marketplace_credit_refunds.get(&order_id).unwrap();
        assert_eq!(ref_rec.seller_user_id, item1.publisher_id);
        assert_eq!(ref_rec.seller_shortfall_credits, 24);
    }

    // P2-3: Toss outbound HTTP during order cancel MUST NOT hold state.commerce.inner write lock!
    struct LockCheckingProvider {
        commerce: Arc<crate::routes::commerce::CommerceState>,
        payload: Mutex<serde_json::Value>,
        lock_free_seen: AtomicBool,
    }
    impl OutboundHttpClient for LockCheckingProvider {
        fn execute(&self, _req: &OutboundRequest) -> Result<OutboundResponse, OutboundError> {
            assert!(
                self.commerce.inner.try_read().is_ok(),
                "commerce write lock must not be held during Toss HTTP"
            );
            self.lock_free_seen.store(true, Ordering::SeqCst);
            Ok(OutboundResponse {
                status: 200,
                headers: vec![],
                body: self.payload.lock().unwrap().to_string().into(),
            })
        }
    }
    let provider = Arc::new(LockCheckingProvider {
        commerce: state.commerce.clone(),
        payload: Mutex::new(json!({})),
        lock_free_seen: AtomicBool::new(false),
    });
    state = state.with_outbound(provider.clone());
    state.config.commerce_payment =
        crate::routes::commerce_payment_provider::Settings::from_env(|k| match k {
            "TOSS_PAYMENTS_CLIENT_KEY" => Some("test_ck_lock".into()),
            "TOSS_PAYMENTS_SECRET_KEY" => Some("test_sk_lock".into()),
            "COMMERCE_PAYMENTS_ENABLED" => Some("true".into()),
            _ => None,
        });
    let ord = body_json(
        &crate::routes::commerce::handle_with_core(
            &state,
            &make_req(
                HttpMethod::Post,
                &format!("/api/commerce/market/{}/orders", item2.id),
                vec![],
                Some(json!({ "requestId": "req-toss-lock-1", "acceptedTerms": true })),
            ),
            &user_ctx(buyer),
        )
        .unwrap()
        .unwrap(),
    );
    let oid = ord["orderId"].as_str().unwrap().to_string();
    *provider.payload.lock().unwrap() = json!({"orderId": oid, "paymentKey": "pk-lock-1", "totalAmount": 300, "balanceAmount": 300, "status": "DONE", "currency": "KRW"});
    {
        let mut g = state.commerce.inner.write().unwrap();
        let o = g.orders.get_mut(&oid).unwrap();
        o.status = "DONE".into();
        o.payment_key = Some("pk-lock-1".into());
        o.provider_mode = Some("test".into());
        o.provider_verified = true;
    }
    *provider.payload.lock().unwrap() = json!({"orderId": oid, "paymentKey": "pk-lock-1", "totalAmount": 300, "balanceAmount": 0, "status": "CANCELED", "currency": "KRW"});
    let tossed = crate::routes::commerce::handle_with_core(
        &state,
        &make_req(
            HttpMethod::Post,
            &format!("/api/admin/commerce/orders/{oid}/cancel"),
            vec![],
            Some(json!({ "reason": "락 해제 검증" })),
        ),
        &user_ctx(admin_id),
    )
    .unwrap()
    .unwrap();
    assert_eq!(tossed.status, 200);
    assert!(provider.lock_free_seen.load(Ordering::SeqCst));
    assert_eq!(body_json(&tossed)["status"], json!("CANCELED"));
}
