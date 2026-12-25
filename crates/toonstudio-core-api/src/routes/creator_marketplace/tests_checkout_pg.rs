#![forbid(unsafe_code)]
//! 격리된 PG17 이중 인스턴스 결제 권한 및 CAS 회귀 검사.

use super::*;

#[test]
#[ignore = "requires a new disposable localhost PostgreSQL 17 review_fixture database"]
fn two_pg_replicas_refresh_paid_market_authority_and_fail_closed() {
    use super::super::tests::publish_one;
    use crate::routes::commerce::{
        cancel_order_and_reconcile_entitlement, CommerceEntitlementRecord, CommerceOrderRecord,
        MarketPriceRule,
    };
    use crate::routes::domain_store::{DomainStore, Snapshot};
    use crate::storage::CoreStorage;
    let dsn = std::env::var("TEST_DOMAIN_PG17_DSN").expect("disposable localhost PG fixture DSN");
    assert!(
        dsn.starts_with("postgres://fixture_admin@127.0.0.1:")
            && dsn.ends_with("/review_fixture?sslmode=disable")
    );
    let cfg = ServerConfig::from_env_map(|key| (key == "RUST_PG_WRITE_DSN").then(|| dsn.clone()))
        .unwrap();
    let writer =
        crate::pg_write::PgWritePool::open(cfg.pg_write_settings.as_ref().unwrap()).unwrap();
    assert!(
        writer.load("commerce").unwrap().is_none(),
        "a newly initialized fixture is required"
    );
    let storage = Arc::new(InMemoryStorage::new());
    let seller = "11111111-1111-4111-8111-111111111111";
    let buyer = "22222222-2222-4222-8222-222222222222";
    let other = "33333333-3333-4333-8333-333333333333";
    for uid in [seller, buyer, other] {
        seed_user(&storage, uid, "user", "active");
    }
    let mut a = CoreState::with_storage(cfg.clone(), storage.clone(), "in-memory");
    a.storage
        .set_app_config(crate::storage_types::AppConfigRecord {
            monetization_enabled: true,
            billing_mode: "paid".into(),
            ..Default::default()
        })
        .unwrap();
    let publish = |pkg: &str| {
        publish_one(
            &a,
            &a.creator_marketplace,
            &a.creator_marketplace_attachments,
            seller,
            brush_manifest(pkg, "격리 결제 시험", "1.0.0"),
        )["id"]
            .as_str()
            .unwrap()
            .to_string()
    };
    let bought = publish("fixture/bought");
    let changed = publish("fixture/changed");
    let hidden = publish("fixture/hidden");
    let cas = publish("fixture/cas");
    let explicit_free_starter = starter_records().values().next().unwrap().id.clone();
    let set_price = |release: &str, price: u64, purchasable: bool| {
        a.journal
            .run(&a, a.commerce.as_ref(), false, || {
                a.commerce.inner.write().unwrap().market_prices.insert(
                    release.into(),
                    MarketPriceRule {
                        title_id: release.into(),
                        price_krw: price,
                        purchasable,
                    },
                );
                Ok(())
            })
            .unwrap()
    };
    set_price(&bought, 300, true);
    set_price(&changed, 0, true);
    set_price(&hidden, 0, true);
    set_price(&explicit_free_starter, 0, true);
    let order: CommerceOrderRecord = serde_json::from_value(json!({"id":"fixture-order","userId":buyer,"titleId":bought,"amount":300,"currency":"KRW","provider":"toss","status":"DONE","paymentKey":"fixture-key","providerMode":"live","providerVerified":true,"balanceAmount":300,"idempotencyKey":null,"createdAt":"2026-12-01T00:00:00Z","updatedAt":"2026-12-01T00:00:00Z"})).unwrap();
    a.journal
        .run(&a, a.commerce.as_ref(), false, || {
            let mut authority = a.commerce.inner.write().unwrap();
            authority.orders.insert(order.id.clone(), order.clone());
            authority.entitlements.insert(
                (buyer.into(), bought.clone()),
                CommerceEntitlementRecord {
                    user_id: buyer.into(),
                    title_id: bought.clone(),
                    order_id: order.id.clone(),
                    granted_at: order.updated_at.clone(),
                },
            );
            Ok(())
        })
        .unwrap();
    // Independent writer pool and cache, deliberately hydrated with the soon-to-be stale data.
    let b = CoreState::with_storage(cfg.clone(), storage, "in-memory");
    let acquire = |state: &CoreState, uid: &str, release: &str| {
        handle(
            state,
            &state.creator_marketplace,
            &state.creator_marketplace_attachments,
            &make_req(
                HttpMethod::Post,
                &format!("/api/creator/marketplace/library/acquisitions/{release}"),
                vec![],
                None,
            ),
            &user_ctx(uid),
        )
    };
    assert_eq!(acquire(&b, buyer, &bought).unwrap().unwrap().status, 200);
    assert!(b.commerce.has_entitlement_any(buyer, &[&bought]));
    a.journal
        .run(&a, a.commerce.as_ref(), false, || {
            cancel_order_and_reconcile_entitlement(
                &mut a.commerce.inner.write().unwrap(),
                &order.id,
                "2026-12-02T00:00:00Z",
            )
            .unwrap();
            Ok(())
        })
        .unwrap();
    assert!(
        b.commerce.has_entitlement_any(buyer, &[&bought]),
        "replica B still holds a stale in-memory purchase"
    );
    assert_eq!(
        acquire(&b, buyer, &bought)
            .expect_api_err(
                "canceled entitlement cannot survive in stale replica or acquired library"
            )
            .status,
        402
    );
    assert_eq!(
        acquire(&b, other, &changed).unwrap().unwrap().status,
        200,
        "explicit zero-priced available item is free"
    );
    assert_eq!(b.commerce.lookup_market_price(&[&changed]), Some((true, 0)));
    set_price(&changed, 420, true);
    let paid = acquire(&b, buyer, &changed)
        .expect_api_err("old free price must not authorize a new buyer");
    assert_eq!(paid.status, 402);
    // Replica B must read authoritative pricing from PG rather than stale local cache.
    let detail_b = body_json(
        &handle(
            &b,
            &b.creator_marketplace,
            &b.creator_marketplace_attachments,
            &make_req(
                HttpMethod::Get,
                &format!("/api/creator/marketplace/resources/{changed}"),
                vec![],
                None,
            ),
            &anon_ctx(),
        )
        .unwrap()
        .unwrap(),
    );
    assert_eq!(detail_b["catalog"]["priceKrw"], json!(420));
    let newest_b = body_json(
        &handle(
            &b,
            &b.creator_marketplace,
            &b.creator_marketplace_attachments,
            &make_req(
                HttpMethod::Get,
                "/api/creator/marketplace/resources?sort=newest&limit=20",
                vec![],
                None,
            ),
            &anon_ctx(),
        )
        .unwrap()
        .unwrap(),
    );
    let changed_row = newest_b["items"]
        .as_array()
        .unwrap()
        .iter()
        .find(|item| item["id"] == json!(changed))
        .expect("changed resource in newest list");
    assert_eq!(changed_row["catalog"]["priceKrw"], json!(420));
    set_price(&changed, 0, false);
    assert_eq!(
        acquire(&b, buyer, &changed)
            .expect_api_err("disabled listing is not free")
            .status,
        403
    );
    // Existing legitimate free acquisition is grandfathered; a new buyer is denied.
    assert_eq!(acquire(&b, other, &changed).unwrap().unwrap().status, 200);
    let delist = handle(
        &a,
        &a.creator_marketplace,
        &a.creator_marketplace_attachments,
        &make_req(
            HttpMethod::Delete,
            &format!("/api/creator/marketplace/resources/{hidden}"),
            vec![],
            None,
        ),
        &user_ctx(seller),
    )
    .unwrap()
    .unwrap();
    assert_eq!(delist.status, 200);
    assert_eq!(
        acquire(&b, buyer, &hidden)
            .expect_api_err("delisted resource must not be acquired")
            .status,
        404
    );
    // A provider success may be followed by CAS loss in a different process.
    // Simulate it with a mock that advances the isolated DB revision just before returning DONE.
    let pending: CommerceOrderRecord = serde_json::from_value(json!({"id":"fixture-race","userId":buyer,"titleId":cas,"amount":300,"currency":"KRW","provider":"toss","status":"READY","paymentKey":null,"providerMode":"live","idempotencyKey":null,"createdAt":"2026-12-01T00:00:00Z","updatedAt":"2026-12-01T00:00:00Z"})).unwrap();
    a.journal
        .run(&a, a.commerce.as_ref(), false, || {
            a.commerce
                .inner
                .write()
                .unwrap()
                .orders
                .insert(pending.id.clone(), pending.clone());
            Ok(())
        })
        .unwrap();
    use crate::outbound_http::{
        OutboundError, OutboundHttpClient, OutboundRequest, OutboundResponse,
    };
    use std::sync::atomic::{AtomicBool, Ordering};
    struct CasRaceProvider {
        writer: crate::pg_write::PgWritePool,
        first: AtomicBool,
    }
    impl OutboundHttpClient for CasRaceProvider {
        fn execute(&self, req: &OutboundRequest) -> Result<OutboundResponse, OutboundError> {
            assert_eq!(
                req.method, "GET",
                "production reconciliation must never POST a charge"
            );
            assert_eq!(
                req.url,
                "https://api.tosspayments.com/v1/payments/fixture-race-key"
            );
            if self.first.swap(false, Ordering::SeqCst) {
                let prior = self.writer.load("commerce").unwrap().unwrap();
                self.writer
                    .save(
                        "commerce",
                        &Snapshot {
                            revision: prior.revision + 1,
                            payload: prior.payload,
                        },
                    )
                    .unwrap();
            }
            Ok(OutboundResponse{status:200,headers:vec![],body:json!({"orderId":"fixture-race","paymentKey":"fixture-race-key","totalAmount":300,"balanceAmount":300,"status":"DONE","currency":"KRW"}).to_string().into()})
        }
    }
    a.config.node_env = "production".into();
    a.config.commerce_payment =
        crate::routes::commerce_payment_provider::Settings::from_env(|name| match name {
            "TOSS_PAYMENTS_CLIENT_KEY" => Some("live_ck_fixture".into()),
            "TOSS_PAYMENTS_SECRET_KEY" => Some("live_sk_fixture".into()),
            "COMMERCE_PAYMENTS_ENABLED" | "PRODUCTION_TOSS_ALLOW_LIVE" => Some("true".into()),
            "PRODUCTION_INTEGRATION_COST_POLICY" => Some("explicit-cost-enabled".into()),
            _ => None,
        });
    a = a.with_outbound(Arc::new(CasRaceProvider {
        writer: crate::pg_write::PgWritePool::open(cfg.pg_write_settings.as_ref().unwrap())
            .unwrap(),
        first: AtomicBool::new(true),
    }));
    let confirm = || {
        a.journal.run(&a,a.commerce.as_ref(),false,||crate::routes::commerce::handle_with_core(&a,&make_req(HttpMethod::Post,"/api/commerce/confirm",vec![],Some(json!({"orderId":"fixture-race","paymentKey":"fixture-race-key","amount":300}))),&user_ctx(buyer)))
    };
    assert_eq!(
        confirm()
            .expect_api_err("CAS lost after provider DONE")
            .status,
        503
    );
    assert_eq!(
        a.commerce.inner.read().unwrap().orders["fixture-race"].status,
        "READY"
    );
    assert_eq!(
        acquire(&b, buyer, &cas)
            .expect_api_err("failed commit cannot grant access")
            .status,
        402
    );
    assert_eq!(body_json(&confirm().unwrap().unwrap())["status"], "DONE");
    assert_eq!(acquire(&b, buyer, &cas).unwrap().unwrap().status, 200);
    // A third replica has its own local config, default monetization off. It must
    // not grant unknown or positive-price resources as free; explicit zero in PG is allowed.
    let independent_storage = Arc::new(InMemoryStorage::new());
    for uid in [seller, buyer, other] {
        seed_user(&independent_storage, uid, "user", "active");
    }
    assert!(!independent_storage.get_app_config().monetization_enabled);
    let mut c = CoreState::with_storage(cfg.clone(), independent_storage, "in-memory");
    c.config.node_env = "production".into();
    assert_eq!(
        acquire(&c, other, &explicit_free_starter)
            .unwrap()
            .unwrap()
            .status,
        200,
        "actual starter explicitly priced zero in PG"
    );
    assert_eq!(
        acquire(&c, other, &bought)
            .expect_api_err("explicit paid price survives local free default")
            .status,
        402
    );
    assert_eq!(
        acquire(&c, buyer, &changed)
            .expect_api_err("disabled zero price is not a free offer")
            .status,
        403
    );
    assert_eq!(
        acquire(&c, other, &cas)
            .expect_api_err("unknown price cannot become free via local flag")
            .status,
        503
    );
    assert_eq!(
        acquire(&c, buyer, &cas).unwrap().unwrap().status,
        200,
        "verified prior entitlement survives policy ambiguity"
    );
    assert_eq!(
        acquire(&c, buyer, &hidden)
            .expect_api_err("hidden resource remains inaccessible")
            .status,
        404
    );
    // Invalid fresh snapshot cannot authorize a stale purchase or zero price.
    let snapshot = writer.load("commerce").unwrap().unwrap();
    writer
        .save(
            "commerce",
            &Snapshot {
                revision: snapshot.revision + 1,
                payload: json!("invalid fixture payload"),
            },
        )
        .unwrap();
    assert_eq!(
        acquire(&b, buyer, &bought)
            .expect_api_err("invalid authority snapshot must fail closed")
            .status,
        503
    );
    writer
        .save(
            "commerce",
            &Snapshot {
                revision: snapshot.revision + 2,
                payload: snapshot.payload,
            },
        )
        .unwrap();
}
