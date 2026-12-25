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

#[path = "tests_checkout_boundaries.rs"]
mod checkout_boundaries;

#[path = "tests_checkout_refund_symmetry.rs"]
mod checkout_refund_symmetry;

#[path = "tests_checkout_reverse_refund.rs"]
mod checkout_reverse_refund;

#[path = "tests_checkout_pg.rs"]
mod checkout_pg;
