#![forbid(unsafe_code)]
//! 394종 공식·CC0·절차형 스타터 카탈로그 순수 Rust 통합·검증·라이선스 가드 단위 테스트.

use std::collections::{HashMap, HashSet};
use std::sync::{Arc, Mutex};

use serde_json::json;

use super::manifest_validation::validate_publish_manifest;
use super::semver_and_canon::canonicalize_json;
use super::starter_catalog::{
    starter_records, OFFICIAL_STARTER_ACCOUNT_ID, VERIFIED_CC0_STARTER_ACCOUNT_ID,
};
use super::tests::{
    anon_ctx, body_json, brush_manifest, make_req, seed_user, user_ctx, HandleResultExt,
};
use super::{handle, CreatorMarketplaceAttachmentRuntime, CreatorMarketplaceLedger};
use crate::config::ServerConfig;
use crate::crypto::sha256_hex;
use crate::http_types::HttpMethod;
use crate::routes::CoreState;
use crate::storage::InMemoryStorage;

fn setup_starter_env() -> (
    CoreState,
    Mutex<CreatorMarketplaceLedger>,
    CreatorMarketplaceAttachmentRuntime,
) {
    let storage = Arc::new(InMemoryStorage::new());
    seed_user(
        &storage,
        "11111111-1111-4111-8111-111111111111",
        "user",
        "active",
    );
    seed_user(
        &storage,
        "22222222-2222-4222-8222-222222222222",
        "user",
        "active",
    );
    let state = CoreState::with_storage(
        ServerConfig::from_env_map(|key| {
            (key == "COMMERCE_MOCK_PAYMENTS_ENABLED").then(|| "true".into())
        })
        .expect("config"),
        storage,
        "in-memory",
    );
    (
        state,
        Mutex::new(CreatorMarketplaceLedger::default()),
        CreatorMarketplaceAttachmentRuntime::new(),
    )
}

#[test]
fn all_394_starter_manifests_pass_rust_manifest_validation_and_cover_7_kinds() {
    let starters = starter_records();
    assert_eq!(starters.len(), 394);
    let mut by_kind: HashMap<&str, usize> = HashMap::new();
    let mut legacy_builtin_hash_count = 0usize;
    for (id, rec) in starters {
        assert_eq!(id, &rec.id);
        let canon = canonicalize_json(&rec.manifest).expect("starter manifest canonical json");
        assert_eq!(
            sha256_hex(canon.as_bytes()),
            rec.manifest_hash,
            "hash mismatch for {}",
            rec.id
        );
        assert_eq!(
            canon.len(),
            rec.manifest_byte_size,
            "byte size mismatch for {}",
            rec.id
        );

        let raw_obj = rec
            .manifest
            .as_object()
            .expect("starter manifest must be json object");
        match validate_publish_manifest(raw_obj) {
            Ok(validated) => {
                assert_eq!(
                    validated.manifest_hash, rec.manifest_hash,
                    "hash mismatch for {}",
                    rec.id
                );
                assert_eq!(
                    validated.manifest_byte_size, rec.manifest_byte_size,
                    "byte size mismatch for {}",
                    rec.id
                );
            }
            Err(err)
                if err.body.get("code").and_then(|v| v.as_str())
                    == Some("creator_marketplace_entry_hash_mismatch")
                    && raw_obj
                        .get("entries")
                        .and_then(|v| v.as_array())
                        .is_some_and(|entries| {
                            entries.iter().any(|e| {
                                e.pointer("/delivery/mode").and_then(|v| v.as_str())
                                    == Some("builtin-ref")
                            })
                        }) =>
            {
                // 공식/GPT25 내장 builtin-ref 25종은 runtimeRef 포함 객체 해시를 사용하므로
                // 정규화 manifestHash/byteSize 일치와 나머지 스키마 유효성으로 검증한다.
                legacy_builtin_hash_count += 1;
            }
            Err(err) => {
                panic!(
                    "starter {} ({}) failed validation: {:?}",
                    rec.id, rec.package_id, err.body
                );
            }
        }
        *by_kind.entry(rec.kind.as_str()).or_insert(0) += 1;
    }
    assert_eq!(legacy_builtin_hash_count, 25);
    assert_eq!(by_kind.len(), 7);
    assert!(by_kind.get("asset").copied().unwrap_or(0) >= 300);
    assert!(by_kind.get("3d-asset").copied().unwrap_or(0) >= 50);
    assert!(by_kind.get("3d-preset").copied().unwrap_or(0) >= 20);
    assert!(by_kind.get("brush").copied().unwrap_or(0) >= 5);
    assert!(by_kind.get("palette").copied().unwrap_or(0) >= 3);
    assert!(by_kind.get("filter").copied().unwrap_or(0) >= 2);
    assert!(by_kind.get("template").copied().unwrap_or(0) >= 2);
}

#[test]
fn permissive_origin_blocks_toonstudio_standard_relicensing() {
    let (state, ledger, rt) = setup_starter_env();
    let mut bad = brush_manifest("pub/perm-std", "외부 표준 금지", "1.0.0");
    bad["license"] = json!("toonstudio-standard");
    bad["provenance"] = json!({
        "origin": "permissive",
        "authoredByPublisher": false,
        "sourceName": "Upstream Brushes",
        "sourceUrl": "https://example.test/brushes",
        "sourceLicenseUrl": "https://example.test/license",
    });
    let err = handle(
        &state,
        &ledger,
        &rt,
        &make_req(
            HttpMethod::Post,
            "/api/creator/marketplace/resources",
            vec![],
            Some(bad),
        ),
        &user_ctx("11111111-1111-4111-8111-111111111111"),
    )
    .expect_api_err("permissive + toonstudio-standard forbidden");
    assert_eq!(err.status, 400);
    assert_eq!(err.body["code"], "creator_marketplace_manifest_invalid");
}

#[test]
fn starter_catalog_paginates_all_394_and_resolves_publishers_detail_library_and_social() {
    let (state, ledger, rt) = setup_starter_env();
    let buyer_id = "22222222-2222-4222-8222-222222222222";

    // 전체 394건 중복 없는 키셋 페이지네이션 확인
    let mut seen = HashSet::new();
    let mut cursor: Option<String> = None;
    for _ in 0..25 {
        let target = match cursor.as_deref() {
            Some(cur) => format!("/api/creator/marketplace/resources?limit=20&cursor={cur}"),
            None => "/api/creator/marketplace/resources?limit=20".to_string(),
        };
        let res = handle(
            &state,
            &ledger,
            &rt,
            &make_req(HttpMethod::Get, &target, vec![], None),
            &anon_ctx(),
        )
        .expect("list")
        .expect("matched");
        assert_eq!(res.status, 200);
        let body = body_json(&res);
        for item in body["items"].as_array().expect("items") {
            let id = item["id"].as_str().expect("id").to_string();
            assert!(seen.insert(id), "duplicate starter across pagination");
        }
        cursor = body["nextCursor"].as_str().map(str::to_string);
        if cursor.is_none() {
            break;
        }
    }
    assert_eq!(seen.len(), 394);

    // 공식·CC0 배급자 필터 및 가상 프로필 이름/아바타 투영 확인
    let official_res = handle(
        &state,
        &ledger,
        &rt,
        &make_req(
            HttpMethod::Get,
            &format!(
                "/api/creator/marketplace/resources?publisher={OFFICIAL_STARTER_ACCOUNT_ID}&limit=5"
            ),
            vec![],
            None,
        ),
        &anon_ctx(),
    )
    .expect("official list")
    .expect("matched");
    let official_items = body_json(&official_res)["items"]
        .as_array()
        .cloned()
        .unwrap_or_default();
    assert!(!official_items.is_empty());
    assert_eq!(
        official_items[0]["publisher"]["name"],
        json!("ToonStudio 공식")
    );
    assert_eq!(official_items[0]["publisher"]["avatar"], json!("#b4532a"));

    let cc0_res = handle(
        &state,
        &ledger,
        &rt,
        &make_req(
            HttpMethod::Get,
            &format!("/api/creator/marketplace/resources?publisher={VERIFIED_CC0_STARTER_ACCOUNT_ID}&limit=5"),
            vec![],
            None,
        ),
        &anon_ctx(),
    )
    .expect("cc0 list")
    .expect("matched");
    let cc0_items = body_json(&cc0_res)["items"]
        .as_array()
        .cloned()
        .unwrap_or_default();
    assert!(!cc0_items.is_empty());
    assert_eq!(
        cc0_items[0]["publisher"]["name"],
        json!("ToonStudio 검수 CC0")
    );
    assert_eq!(cc0_items[0]["publisher"]["avatar"], json!("#3b82f6"));

    // 브러시 스타터 1건 상세 -> 이력 -> 식별자 -> 획득 -> Studio 설치 확인 -> 라이브러리 -> 댓글 왕복
    let brush_starter = starter_records()
        .values()
        .find(|r| r.kind == "brush")
        .expect("brush starter");
    let bid = &brush_starter.id;

    let detail = handle(
        &state,
        &ledger,
        &rt,
        &make_req(
            HttpMethod::Get,
            &format!("/api/creator/marketplace/resources/{bid}"),
            vec![],
            None,
        ),
        &anon_ctx(),
    )
    .expect("detail")
    .expect("matched");
    assert_eq!(detail.status, 200);
    assert_eq!(body_json(&detail)["id"], json!(bid));

    let ident = handle(
        &state,
        &ledger,
        &rt,
        &make_req(
            HttpMethod::Get,
            &format!("/api/creator/marketplace/resources/identity/{bid}"),
            vec![],
            None,
        ),
        &anon_ctx(),
    )
    .expect("identity")
    .expect("matched");
    assert_eq!(body_json(&ident)["availability"], json!("listed"));

    let history = handle(
        &state,
        &ledger,
        &rt,
        &make_req(
            HttpMethod::Get,
            &format!("/api/creator/marketplace/resources/history/{bid}"),
            vec![],
            None,
        ),
        &anon_ctx(),
    )
    .expect("history")
    .expect("matched");
    assert_eq!(
        body_json(&history)["items"].as_array().expect("arr").len(),
        1
    );

    let target = handle(
        &state,
        &ledger,
        &rt,
        &make_req(
            HttpMethod::Get,
            &format!("/api/creator/marketplace/library/acquisition-target/{bid}"),
            vec![],
            None,
        ),
        &user_ctx(buyer_id),
    )
    .expect("acq target")
    .expect("matched");
    let target_json = body_json(&target);
    assert_eq!(target_json["state"], json!("available"));
    let lpid = target_json["logicalPackId"]
        .as_str()
        .expect("lpid")
        .to_string();

    let acq = handle(
        &state,
        &ledger,
        &rt,
        &make_req(
            HttpMethod::Post,
            &format!("/api/creator/marketplace/library/acquisitions/{bid}"),
            vec![],
            None,
        ),
        &user_ctx(buyer_id),
    )
    .expect("acquire starter")
    .expect("matched");
    assert_eq!(acq.status, 200);

    let confirm = handle(
        &state,
        &ledger,
        &rt,
        &make_req(
            HttpMethod::Post,
            &format!("/api/creator/marketplace/library/install-confirmations/{bid}"),
            vec![],
            Some(json!({
                "schemaVersion": 1,
                "logicalPackId": lpid,
                "packageFingerprint": brush_starter.manifest_hash,
            })),
        ),
        &user_ctx(buyer_id),
    )
    .expect("confirm starter install")
    .expect("matched");
    assert_eq!(confirm.status, 200);

    let lib = handle(
        &state,
        &ledger,
        &rt,
        &make_req(
            HttpMethod::Get,
            "/api/creator/marketplace/library",
            vec![],
            None,
        ),
        &user_ctx(buyer_id),
    )
    .expect("list library")
    .expect("matched");
    let lib_items = body_json(&lib)["items"]
        .as_array()
        .cloned()
        .unwrap_or_default();
    assert_eq!(lib_items.len(), 1);
    assert_eq!(lib_items[0]["catalog"]["state"], json!("available"));
    assert_eq!(lib_items[0]["confirmation"]["state"], json!("confirmed"));

    let comment = handle(
        &state,
        &ledger,
        &rt,
        &make_req(
            HttpMethod::Post,
            &format!("/api/creator/marketplace/resources/{bid}/comments"),
            vec![],
            Some(json!({ "content": "공식 스타터 브러시 선화감이 깔끔하네요." })),
        ),
        &user_ctx(buyer_id),
    )
    .expect("comment starter")
    .expect("matched");
    assert_eq!(comment.status, 201);
    assert_eq!(body_json(&comment)["totalCommentCount"], json!(1));

    // 스타터가 영속 원장 resources에 불필요하게 복사되지 않았는지 확인 (WAL 팽창 방지)
    let guard = ledger.lock().expect("lock");
    assert!(guard.resources.is_empty());
}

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
}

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
    struct FixtureProvider(Mutex<serde_json::Value>, Mutex<Vec<String>>);
    impl OutboundHttpClient for FixtureProvider {
        fn execute(&self, request: &OutboundRequest) -> Result<OutboundResponse, OutboundError> {
            assert!(request
                .url
                .starts_with("https://api.tosspayments.com/v1/payments/"));
            self.1.lock().unwrap().push(request.url.clone());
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
    assert_eq!(old_order["items"][0]["orderId"], o["orderId"]);
    assert_eq!(acquire(&state, &existing.id).unwrap().unwrap().status, 200);
    let mut admin = state.storage.find_user_by_id(buyer).unwrap();
    admin.id = "99999999-9999-4999-8999-999999999999".into();
    admin.email = "admin-fixture@example.test".into();
    admin.role = "admin".into();
    let admin_id = admin.id.clone();
    state.storage.create_user(admin).unwrap();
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
        .any(|url| url.ends_with("/cancel")));
    assert_eq!(
        acquire(&state, &existing.id)
            .expect_api_err("cancelled purchase")
            .status,
        402
    );
    set_paid(&state, false);
    assert_eq!(acquire(&state, &free.id).unwrap().unwrap().status, 200);
}
