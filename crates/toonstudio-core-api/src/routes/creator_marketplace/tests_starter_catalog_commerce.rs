#![forbid(unsafe_code)]
//! 스타터 카탈로그 유료 모드 상거래 계약 및 크레딧 결제·투영 통합 테스트.

use serde_json::json;

use super::setup_starter_env;
use super::super::handle;
use super::super::starter_catalog::starter_records;
use super::super::tests::{anon_ctx, body_json, make_req, user_ctx, HandleResultExt};
use crate::http_types::HttpMethod;

#[test]
fn paid_mode_commerce_contract_and_credit_checkout_unlock_library_acquisition() {
    let (state, _, _) = setup_starter_env();
    let buyer_id = "22222222-2222-4222-8222-222222222222";

    // 유료 모드 켜기 + 크레딧 지갑 유료 운영·충전 준비
    state
        .storage
        .set_app_config(crate::storage_types::AppConfigRecord {
            monetization_enabled: true,
            billing_mode: "paid".into(),
            ..Default::default()
        })
        .expect("enable paid mode");
    {
        let mut wallet = state.membership_wallet.lock().expect("wallet lock");
        wallet.paid_operations_enabled = true;
        wallet.grant_lot(
            crate::routes::membership_wallet::GrantLotInput {
                user_id: buyer_id,
                asset: "studio_credit",
                amount: 500,
                source: "purchase",
                source_key: "test-topup-credit-checkout",
                source_ref: None,
                expires_at_ms: None,
                reason: "테스트 충전",
                metadata: json!({}),
                entry_type: None,
            },
            1_700_000_000_000,
        );
    }

    let mut starter_iter = starter_records().values();
    let card_starter = starter_iter.next().expect("starter 1");
    let credit_starter = starter_iter.next().expect("starter 2");
    let odd_price_starter = starter_iter.next().expect("starter 3");

    // 1) /api/commerce/config: 레거시 + @toonstudio/contracts/commerce 필드 동시 충족
    let cfg_res = crate::routes::commerce::handle_with_core(
        &state,
        &make_req(HttpMethod::Get, "/api/commerce/config", vec![], None),
        &anon_ctx(),
    )
    .expect("config")
    .expect("matched");
    let cfg_json = body_json(&cfg_res);
    assert_eq!(cfg_json["operationMode"], json!("paid"));
    assert_eq!(cfg_json["provider"], json!("mock"));
    assert_eq!(cfg_json["checkoutEnabled"], json!(true));
    assert_eq!(cfg_json["monetizationEnabled"], json!(true));

    // 2) 카드/모의 결제 흐름: quote -> orders(requestId) -> confirm -> library acquire -> orders(items)
    let quote_res = crate::routes::commerce::handle_with_core(
        &state,
        &make_req(
            HttpMethod::Get,
            &format!("/api/commerce/market/{}/quote", card_starter.id),
            vec![],
            None,
        ),
        &user_ctx(buyer_id),
    )
    .expect("quote")
    .expect("matched");
    let qj = body_json(&quote_res);
    assert_eq!(qj["resourceId"], json!(card_starter.id));
    assert_eq!(
        qj["productId"],
        json!(format!(
            "{}/{}",
            card_starter.publisher_id, card_starter.package_id
        ))
    );
    assert_eq!(qj["productType"], json!("market-resource"));
    assert_eq!(qj["checkoutRequired"], json!(true));
    assert_eq!(qj["amount"], json!(300));

    // 미결제 상태 라이브러리 획득은 402
    let unpaid_err = handle(
        &state,
        &state.creator_marketplace,
        &state.creator_marketplace_attachments,
        &make_req(
            HttpMethod::Post,
            &format!(
                "/api/creator/marketplace/library/acquisitions/{}",
                card_starter.id
            ),
            vec![],
            None,
        ),
        &user_ctx(buyer_id),
    )
    .expect_api_err("unpaid 402");
    assert_eq!(unpaid_err.status, 402);

    let ord_res = crate::routes::commerce::handle_with_core(
        &state,
        &make_req(
            HttpMethod::Post,
            &format!("/api/commerce/market/{}/orders", card_starter.id),
            vec![],
            Some(json!({ "requestId": "req-market-card-1", "acceptedTerms": true })),
        ),
        &user_ctx(buyer_id),
    )
    .expect("create order")
    .expect("matched");
    assert_eq!(ord_res.status, 201);
    let oj = body_json(&ord_res);
    let order_id = oj["orderId"].as_str().expect("orderId").to_string();
    let mock_key = oj["mockPaymentKey"]
        .as_str()
        .expect("mockPaymentKey")
        .to_string();
    assert_eq!(oj["productId"], qj["productId"]);
    assert_eq!(oj["amount"], json!(300));

    let conf_res = crate::routes::commerce::handle_with_core(
        &state,
        &make_req(
            HttpMethod::Post,
            "/api/commerce/confirm",
            vec![],
            Some(json!({ "orderId": order_id, "paymentKey": mock_key, "amount": 300 })),
        ),
        &user_ctx(buyer_id),
    )
    .expect("confirm")
    .expect("matched");
    assert_eq!(conf_res.status, 200);
    assert_eq!(body_json(&conf_res)["status"], json!("DONE"));

    let acq_card = handle(
        &state,
        &state.creator_marketplace,
        &state.creator_marketplace_attachments,
        &make_req(
            HttpMethod::Post,
            &format!(
                "/api/creator/marketplace/library/acquisitions/{}",
                card_starter.id
            ),
            vec![],
            None,
        ),
        &user_ctx(buyer_id),
    )
    .expect("acquire after card confirm")
    .expect("matched");
    assert_eq!(acq_card.status, 200);

    let orders_res = crate::routes::commerce::handle_with_core(
        &state,
        &make_req(HttpMethod::Get, "/api/commerce/orders", vec![], None),
        &user_ctx(buyer_id),
    )
    .expect("list orders")
    .expect("matched");
    let orders_json = body_json(&orders_res);
    assert_eq!(orders_json["items"].as_array().expect("items").len(), 1);
    assert_eq!(orders_json["items"][0]["orderId"], json!(order_id));

    // 3) 크레딧 결제 흐름: credit-payment(스타터 리소스 직접 해석) -> library acquire 200
    let credit_res = crate::routes::membership_wallet::handle(
        &state,
        &state.membership_wallet,
        &make_req(
            HttpMethod::Post,
            "/api/membership/marketplace/credit-payment",
            vec![],
            Some(json!({
                "releaseId": credit_starter.id,
                "requestId": "req-market-credit-1",
            })),
        ),
        &user_ctx(buyer_id),
    )
    .expect("credit payment")
    .expect("matched");
    assert_eq!(credit_res.status, 201);
    assert_eq!(body_json(&credit_res)["entitled"], json!(true));

    let acq_credit = handle(
        &state,
        &state.creator_marketplace,
        &state.creator_marketplace_attachments,
        &make_req(
            HttpMethod::Post,
            &format!(
                "/api/creator/marketplace/library/acquisitions/{}",
                credit_starter.id
            ),
            vec![],
            None,
        ),
        &user_ctx(buyer_id),
    )
    .expect("acquire after credit payment")
    .expect("matched");
    assert_eq!(acq_credit.status, 200);

    // 꾸미기 크레딧 구매는 마켓 상거래 주문 목록에 섞이지 않아야 한다.
    let deco_res = crate::routes::membership_wallet::handle(
        &state,
        &state.membership_wallet,
        &make_req(
            HttpMethod::Post,
            "/api/membership/decorations/credit-purchase",
            vec![],
            Some(json!({
                "itemId": "decoration.sample.potted-plant",
                "requestId": "req-deco-1",
            })),
        ),
        &user_ctx(buyer_id),
    )
    .expect("decoration purchase")
    .expect("matched");
    assert_eq!(deco_res.status, 201);

    // 4) GET /api/commerce/orders: 카드 주문 + 크레딧 구매 주문 모두 최신순 투영 확인
    let credit_payment_id = body_json(&credit_res)["buyerPaymentId"]
        .as_str()
        .expect("buyerPaymentId")
        .to_string();
    let combined_orders_res = crate::routes::commerce::handle_with_core(
        &state,
        &make_req(HttpMethod::Get, "/api/commerce/orders", vec![], None),
        &user_ctx(buyer_id),
    )
    .expect("list combined orders")
    .expect("matched");
    assert_eq!(combined_orders_res.status, 200);
    let combined = body_json(&combined_orders_res);
    let combined_items = combined["items"].as_array().expect("items array");
    assert_eq!(combined_items.len(), 2);
    let credit_entry = combined_items
        .iter()
        .find(|item| item["orderId"] == json!(credit_payment_id))
        .expect("credit order projected in GET /api/commerce/orders");
    assert_eq!(credit_entry["provider"], json!("studio_credit"));
    assert_eq!(credit_entry["method"], json!("studio_credit"));
    assert_eq!(credit_entry["status"], json!("DONE"));
    assert_eq!(credit_entry["amount"], json!(300));
    assert_eq!(credit_entry["balanceAmount"], json!(300));
    assert_eq!(
        credit_entry["productId"],
        json!(format!(
            "{}/{}",
            credit_starter.publisher_id, credit_starter.package_id
        ))
    );
    assert_eq!(credit_entry["productName"], json!(credit_starter.name));
    assert_eq!(credit_entry["resourceId"], json!(credit_starter.id));
    assert!(credit_entry["createdAt"].as_str().is_some());
    assert!(credit_entry["paidAt"].as_str().is_some());
    assert!(
        combined_items[0]["createdAt"].as_str().unwrap()
            >= combined_items[1]["createdAt"].as_str().unwrap()
    );

    // 5) GET /api/admin/commerce/orders: 관리자 주문 목록에도 크레딧 주문 투영 + status 필터 준수
    let admin_id = "55555555-5555-4555-8555-555555555555";
    let mut admin = state
        .storage
        .find_user_by_id(buyer_id)
        .expect("seed template");
    admin.id = admin_id.into();
    admin.email = "admin-credit-orders@example.test".into();
    admin.role = "admin".into();
    state.storage.create_user(admin).expect("seed admin");

    let admin_orders = body_json(
        &crate::routes::commerce::handle_with_core(
            &state,
            &make_req(HttpMethod::Get, "/api/admin/commerce/orders", vec![], None),
            &user_ctx(admin_id),
        )
        .expect("admin list orders")
        .expect("matched"),
    );
    assert_eq!(admin_orders["items"].as_array().expect("items").len(), 2);
    assert!(admin_orders["items"]
        .as_array()
        .expect("items")
        .iter()
        .any(|item| item["orderId"] == json!(credit_payment_id)
            && item["provider"] == json!("studio_credit")));

    let admin_canceled = body_json(
        &crate::routes::commerce::handle_with_core(
            &state,
            &make_req(
                HttpMethod::Get,
                "/api/admin/commerce/orders?status=CANCELED",
                vec![],
                None,
            ),
            &user_ctx(admin_id),
        )
        .expect("admin canceled orders")
        .expect("matched"),
    );
    assert!(admin_canceled["items"]
        .as_array()
        .expect("items")
        .is_empty());

    // 6) 10원 비배수 가격(₩305 -> 31 크레딧)도 reservation.metadata.krwAmount를 통해 정확히 305로 투영
    let set_odd_price = crate::routes::commerce::handle_with_core(
        &state,
        &make_req(
            HttpMethod::Post,
            &format!("/api/admin/commerce/market/{}/price", odd_price_starter.id),
            vec![],
            Some(json!({ "priceKrw": 305 })),
        ),
        &user_ctx(admin_id),
    )
    .expect("set 305 krw price")
    .expect("matched");
    assert_eq!(set_odd_price.status, 200);

    let odd_credit_res = crate::routes::membership_wallet::handle(
        &state,
        &state.membership_wallet,
        &make_req(
            HttpMethod::Post,
            "/api/membership/marketplace/credit-payment",
            vec![],
            Some(json!({
                "releaseId": odd_price_starter.id,
                "requestId": "req-market-credit-odd-305",
            })),
        ),
        &user_ctx(buyer_id),
    )
    .expect("odd price credit payment")
    .expect("matched");
    assert_eq!(odd_credit_res.status, 201);
    let odd_credit_json = body_json(&odd_credit_res);
    assert_eq!(odd_credit_json["priceCredits"], json!(31));
    assert_eq!(odd_credit_json["krwAmount"], json!(305));
    let odd_payment_id = odd_credit_json["buyerPaymentId"]
        .as_str()
        .expect("odd buyerPaymentId")
        .to_string();
    {
        let wallet = state.membership_wallet.lock().expect("wallet lock");
        let resv = wallet
            .reservations
            .iter()
            .find(|r| r.id == odd_payment_id)
            .expect("reservation recorded");
        assert_eq!(resv.metadata["krwAmount"], json!(305));
    }

    let odd_orders = body_json(
        &crate::routes::commerce::handle_with_core(
            &state,
            &make_req(HttpMethod::Get, "/api/commerce/orders", vec![], None),
            &user_ctx(buyer_id),
        )
        .expect("list orders after odd credit purchase")
        .expect("matched"),
    );
    let odd_entry = odd_orders["items"]
        .as_array()
        .expect("items")
        .iter()
        .find(|item| item["orderId"] == json!(odd_payment_id))
        .expect("odd price credit order projected");
    assert_eq!(odd_entry["amount"], json!(305));
    assert_eq!(odd_entry["balanceAmount"], json!(305));
}
