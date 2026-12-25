#![forbid(unsafe_code)]
//! 카드 결제와 크레딧 결제가 겹칠 때 환불 순서를 바꿔도 이용권이 대칭으로 회수되는지 검증한다.

use super::*;
use serde_json::Value;

#[test]
fn reverse_credit_then_card_refund_keeps_entitlement_until_both_canceled() {
    use crate::routes::membership_wallet::GrantLotInput;

    let (mut state, _, _) = setup_starter_env();
    let buyer_b = "22222222-2222-4222-8222-222222222222";
    let admin_id = "99999999-9999-4999-8999-999999999999";
    let mut admin = state.storage.find_user_by_id(buyer_b).unwrap();
    admin.id = admin_id.into();
    admin.email = "admin-reverse-refund@example.test".into();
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
    let _item1 = starters.next().unwrap();
    let item2 = starters.next().unwrap();
    let now = crate::crypto::unix_timestamp_ms();
    {
        let mut d = state.membership_wallet.lock().unwrap();
        d.paid_operations_enabled = true;
        d.grant_lot(
            GrantLotInput {
                user_id: buyer_b,
                asset: "studio_credit",
                amount: 200,
                source: "purchase",
                source_key: "topup-reverse-refund-test",
                source_ref: None,
                expires_at_ms: None,
                reason: "테스트 충전",
                metadata: json!({}),
                entry_type: None,
            },
            now,
        );
    }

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

    // 반대 순서: 크레딧을 먼저 환불해도 활성 카드만 권한을 유지하고,
    // 이후 카드도 취소하면 월렛 이용권과 기존 라이브러리 우회가 남지 않아야 한다.
    let reverse_card = body_json(
        &call_commerce(
            HttpMethod::Post,
            &format!("/api/commerce/market/{}/orders", item2.id),
            buyer_b,
            Some(json!({ "requestId": "req-mock-reverse-sym-1", "acceptedTerms": true })),
        )
        .unwrap()
        .unwrap(),
    );
    let reverse_oid = reverse_card["orderId"].as_str().unwrap().to_string();
    let reverse_pk = reverse_card["mockPaymentKey"].as_str().unwrap().to_string();
    assert_eq!(
        call_commerce(
            HttpMethod::Post,
            "/api/commerce/confirm",
            buyer_b,
            Some(json!({ "orderId": reverse_oid, "paymentKey": reverse_pk, "amount": 300 })),
        )
        .unwrap()
        .unwrap()
        .status,
        200
    );
    let reverse_credit_id = {
        let mut d = state.membership_wallet.lock().unwrap();
        let pid = format!("{}/{}", item2.publisher_id, item2.package_id);
        let res = d
            .reserve_studio_credits(
                buyer_b,
                None,
                "market.purchase",
                30,
                "reverse-dual-credit-test",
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
                user_id: buyer_b.into(),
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
            &format!("/api/admin/commerce/orders/{reverse_credit_id}/cancel"),
            admin_id,
            None,
        )
        .unwrap()
        .unwrap()
        .status,
        200
    );
    assert_eq!(acquire(buyer_b, &item2.id).unwrap().unwrap().status, 200);
    assert_eq!(
        call_commerce(
            HttpMethod::Post,
            &format!("/api/admin/commerce/orders/{reverse_oid}/cancel"),
            admin_id,
            None,
        )
        .unwrap()
        .unwrap()
        .status,
        200
    );
    assert_eq!(
        acquire(buyer_b, &item2.id)
            .expect_api_err("reverse both canceled -> 402")
            .status,
        402
    );
}
