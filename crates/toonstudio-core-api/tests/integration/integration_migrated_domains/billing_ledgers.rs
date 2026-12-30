use super::{ledger_http::call, operations_and_creators::with_restart, *};
use toonstudio_core_api::routes::domain_store::{DomainStore, Snapshot};
#[test]
fn team_subscription_membership_mode_dunning_charge_atomicity_and_cancel() {
    with_restart(|c, db, admin, op, again| {
        const ORG: &str = "/api/team-subscriptions/Org";
        let get = |c: &mut KeepAliveClient, cookie: &str, path: &str, expected| {
            call(
                c,
                cookie,
                "GET",
                &format!("{ORG}{path}"),
                Value::Null,
                expected,
            )
        };
        let post = |c: &mut KeepAliveClient, cookie: &str, action: &str, b, expected| {
            call(c, cookie, "POST", &format!("{ORG}/{action}"), b, expected)
        };
        let past = json!({"status":"past_due"});
        let active = json!({"status":"active"});
        let tier = json!({"tierId":"team5","seatCount":70});
        if again {
            let sub = get(c, admin, "", 200);
            assert_eq!(sub["billingMode"], "paid");
            assert_eq!(sub["failedAttempts"], 0);
            assert_eq!(sub["seatCount"], 5);
            let charges = get(c, op, "/charges?limit=1", 200);
            assert_eq!(charges["charges"][0]["method"], "ledger");
            assert_eq!(charges["charges"][0]["approvedAt"], sub["lastChargeAt"]);
            let cancelled = post(c, admin, "cancel", Value::Null, 201);
            assert_eq!(cancelled["status"], "cancelled");
            assert!(cancelled["nextBillingAt"].is_null());
            assert_eq!(post(c, admin, "cancel", Value::Null, 201), cancelled);
            post(c, admin, "ledger-charge", Value::Null, 400);
            post(c, admin, "status", active, 400);
            let reactivated = post(
                c,
                admin,
                "tier",
                json!({"tierId":"studio","seatCount":101}),
                201,
            );
            assert_eq!(reactivated["seatCount"], 5);
            assert_eq!(reactivated["lastChargeAt"], sub["lastChargeAt"]);
            db.save(
                "production_organization_member",
                &Snapshot {
                    revision: 2,
                    payload: json!({"Org":{"operator":"owner"}}),
                },
            )
            .expect("revoke owner");
            get(c, admin, "", 404);
            return;
        }
        let tiers = call(
            c,
            "",
            "GET",
            "/api/team-subscriptions/tiers",
            Value::Null,
            200,
        );
        assert_eq!(tiers["tiers"][3]["monthlyPriceKrw"], 990000);
        get(c, "", "", 403);
        get(c, admin, "", 404);
        db.save(
            "production_organization_member",
            &Snapshot {
                revision: 1,
                payload: json!({"Org":{"admin":"owner","operator":"manager"}}),
            },
        )
        .expect("org projection");
        assert_eq!(get(c, op, "", 200)["status"], "none");
        post(c, op, "tier", tier.clone(), 403);
        post(c, admin, "tier", json!({"tierId":"bogus"}), 400);
        assert_eq!(post(c, admin, "tier", tier, 201)["seatCount"], 5);
        post(c, admin, "ledger-charge", Value::Null, 400);
        let mut cfg = db.get_app_config();
        cfg.billing_mode = "paid".into();
        db.set_app_config(cfg).expect("billing mode");
        for attempt in 1..=3 {
            let changed = post(c, admin, "status", past.clone(), 201);
            assert_eq!(changed["failedAttempts"], attempt);
            assert_eq!(changed["nextRetryAt"].is_null(), attempt == 3);
        }
        assert_eq!(get(c, op, "", 200)["status"], "suspended");
        post(c, admin, "ledger-charge", Value::Null, 400);
        post(c, admin, "status", active, 201);
        post(c, admin, "status", past, 201);
        db.set_fail_next_writes(1);
        post(c, admin, "ledger-charge", Value::Null, 503);
        assert_eq!(get(c, op, "/charges", 200)["charges"], json!([]));
        assert_eq!(get(c, op, "", 200)["status"], "past_due");
        let charge = post(c, admin, "ledger-charge", Value::Null, 201);
        assert_eq!(charge["charge"]["amount"], 29000);
        assert!(charge["charge"]["paymentKey"].is_null());
    });
}

#[test]
fn settlement_kst_fee_rounding_rbac_frozen_sales_and_refund_comparison() {
    with_restart(|c, db, admin, op, again| {
        const ROOT: &str = "/api/marketplace/settlements";
        const ADMIN: &str = "/api/admin/marketplace/settlements";
        let seller = |c: &mut KeepAliveClient, cookie: &str, path: &str, status| {
            call(
                c,
                cookie,
                "GET",
                &format!("{ROOT}/me{path}"),
                Value::Null,
                status,
            )
        };
        let generate = |c: &mut KeepAliveClient, cookie: &str, period: &str, status| {
            call(
                c,
                cookie,
                "POST",
                &format!("{ADMIN}/generate"),
                json!({"period":period}),
                status,
            )
        };
        let sale = |id: &str, status: &str, amount| {
            json!({
                "id": id,
                "orderId": format!("public-{id}"),
                "userId": "buyer",
                "productType": "market-resource",
                "productId": "operator/package",
                "productName": "펜",
                "resourceId": "pen",
                "balanceAmount": amount,
                "providerStatus": status,
                "approvedAt": "2024-01-31T15:00:00Z",
            })
        };
        if !again {
            db.save(
                "commerce_order",
                &Snapshot {
                    revision: 1,
                    payload: json!([
                        sale("one", "DONE", 1004),
                        sale("two", "PARTIAL_CANCELED", 204),
                        sale("three", "CANCELED", 0)
                    ]),
                },
            )
            .expect("import");
            seller(c, "", "", 403);
            generate(c, op, "2024-02", 403);
            assert_eq!(
                generate(c, admin, "2024-13", 400)["code"],
                "marketplace_settlement_period_invalid"
            );
            assert_eq!(
                generate(c, admin, "2099-12", 400)["code"],
                "marketplace_settlement_period_not_closed"
            );
            let summary = seller(c, op, "/summary", 200);
            assert_eq!(summary["awaitingSettlement"][0]["netAmountKrw"], 968);
            let sales = seller(c, op, "/sales?period=2024-02", 200);
            assert_eq!(sales["totals"]["platformFeeKrw"], 240);
            assert_eq!(sales["totals"]["orderCount"], 2);
            db.set_fail_next_writes(1);
            generate(c, admin, "2024-02", 503);
            assert_eq!(seller(c, op, "", 200)["items"], json!([]));
            assert_eq!(
                generate(c, admin, "2024-02", 201)["created"][0]["netAmountKrw"],
                968
            );
        }
        let record = seller(c, op, "?period=2024-02", 200)["items"][0].clone();
        let id = record["id"].as_str().expect("settlement id");
        let detail = format!("/{id}");
        seller(c, admin, &detail, 404);
        let item = seller(c, op, &detail, 200);
        assert_eq!(item["items"][0]["grossAmountKrw"], 1004);
        assert!(item.get("refundDetected").is_none());
        let mutate = |c: &mut KeepAliveClient, action: &str, status| {
            call(
                c,
                op,
                "POST",
                &format!("{ROOT}/{id}/{action}"),
                Value::Null,
                status,
            )
        };
        let review = |c: &mut KeepAliveClient, action: &str, body, status| {
            call(
                c,
                admin,
                "POST",
                &format!("{ADMIN}/{id}/{action}"),
                body,
                status,
            )
        };
        assert_eq!(
            generate(c, admin, "2024-02", 201)["skipped"][0]["settlementId"],
            id
        );
        if again {
            assert_eq!(record["status"], "on_hold");
            assert_eq!(
                review(c, "release", Value::Null, 201)["settlement"]["status"],
                "approved"
            );
            db.save(
                "commerce_order",
                &Snapshot {
                    revision: 2,
                    payload: json!([
                        sale("one", "PARTIAL_CANCELED", 700),
                        sale("two", "DONE", 204)
                    ]),
                },
            )
            .expect("refund");
            let live = call(c, op, "GET", &format!("{ADMIN}/{id}"), Value::Null, 200);
            assert_eq!(live["refundDetected"], true);
            assert_eq!(live["items"][0]["currentBalanceAmountKrw"], 700);
            assert_eq!(live["settlement"]["netAmountKrw"], 968);
            let paid = review(c, "pay", json!({"payoutReference":"book-only"}), 201);
            assert_eq!(paid["settlement"]["status"], "paid");
            assert!(paid["paymentNote"].is_string());
            review(c, "pay", Value::Null, 400);
            mutate(c, "cancel-request", 400);
            let list = call(
                c,
                op,
                "GET",
                &format!("{ADMIN}?status=paid&sellerId=operator"),
                Value::Null,
                200,
            );
            assert_eq!(list["items"][0]["id"], id);
            return;
        }
        mutate(c, "request", 200);
        assert_eq!(
            mutate(c, "request", 400)["code"],
            "marketplace_settlement_invalid_transition"
        );
        mutate(c, "cancel-request", 200);
        mutate(c, "request", 200);
        review(c, "return", json!({"note":"보완"}), 201);
        mutate(c, "request", 200);
        review(c, "approve", Value::Null, 201);
        review(c, "hold", Value::Null, 400);
        review(c, "hold", json!({"reason":"검토"}), 201);
        review(c, "pay", Value::Null, 400);
    });
}
