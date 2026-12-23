#![forbid(unsafe_code)]
//! 상거래 직접 조회(M-6), 원장 암호화 봉인(M-9a), AI 추천 원자적 멱등 검증(L-5) 단위 테스트.

use std::collections::{BTreeMap, HashSet};
use std::sync::Arc;

use serde_json::{json, Value};

use super::commerce_and_projection::{
    has_commerce_entitlement, load_verified_purchasers, resolve_catalog_price_policy,
    resolve_resource_price_krw,
};
use super::recommendations::{execute_recommendation_with, AiRecommendationCompletion};
use super::tests::{
    anon_ctx, asset_manifest, body_json, brush_manifest, make_req, publish_one, seed_user,
    setup_env, user_ctx, HandleResultExt,
};
use super::tests_security_audit::seed_rust_db_user;
use super::types::CachedRecommendationRecord;
use super::*;
use crate::config::ServerConfig;
use crate::crypto::{random_uuid_v4, sha256_hex, unix_timestamp_ms};
use crate::http_types::HttpMethod;
use crate::routes::commerce;
use crate::routes::domain_store::DomainState;
use crate::routes::CoreState;
use crate::rust_db_adapter::RustDbStorage;
use crate::storage::CoreStorage;
use crate::storage_types::AppConfigRecord;

#[test]
fn m6_commerce_direct_read_lookup_colon_key_and_active_admin_gate() {
    let storage = Arc::new(crate::storage::InMemoryStorage::new());
    let pub_id = "11111111-1111-4111-8111-111111111111";
    let buyer_id = "22222222-2222-4222-8222-222222222222";
    let admin_id = "55555555-5555-4555-8555-555555555555";
    let susp_admin_id = "77777777-7777-4777-8777-777777777777";
    seed_user(&storage, pub_id, "user", "active");
    seed_user(&storage, buyer_id, "user", "active");
    seed_user(&storage, admin_id, "admin", "active");
    seed_user(&storage, susp_admin_id, "admin", "suspended");

    let state = CoreState::with_storage(
        ServerConfig::from_env_map(|_| None).expect("cfg"),
        storage,
        "in-memory",
    );
    let ledger = Mutex::new(CreatorMarketplaceLedger::default());
    let rt = CreatorMarketplaceAttachmentRuntime::new();

    state
        .storage
        .set_app_config(AppConfigRecord {
            monetization_enabled: true,
            billing_mode: "paid".into(),
            ..AppConfigRecord::default()
        })
        .expect("paid mode");

    let pkg = "ink-brush-pack";
    let v1 = publish_one(
        &state,
        &ledger,
        &rt,
        pub_id,
        brush_manifest(pkg, "슬래시 없는 브러시", "1.0.0"),
    );
    let v1_id = v1["id"].as_str().expect("v1 id").to_string();
    let colon_key = format!("{pub_id}:{pkg}");

    // 정지된 admin은 상거래 가격 설정 403 차단
    let susp_err = commerce::handle(
        &make_req(
            HttpMethod::Patch,
            &format!("/api/admin/commerce/market/{colon_key}/price"),
            vec![],
            Some(json!({ "priceKrw": 1500, "purchasable": true })),
        ),
        &user_ctx(susp_admin_id),
        &state.config,
        state.storage.as_ref(),
        state.commerce.as_ref(),
    )
    .expect_api_err("suspended admin blocked");
    assert_eq!(susp_err.status, 403);

    // 활성 admin이 {pub}:{pkg} 키로 가격 1500원 설정 -> 마켓 조회에서 직접 O(1) 매칭
    let set_price = commerce::handle(
        &make_req(
            HttpMethod::Patch,
            &format!("/api/admin/commerce/market/{colon_key}/price"),
            vec![],
            Some(json!({ "priceKrw": 1500, "purchasable": true })),
        ),
        &user_ctx(admin_id),
        &state.config,
        state.storage.as_ref(),
        state.commerce.as_ref(),
    )
    .expect("set price")
    .expect("matched");
    assert_eq!(set_price.status, 200);

    let policy = resolve_catalog_price_policy(&state);
    assert_eq!(
        resolve_resource_price_krw(&state, &policy, pub_id, pkg, &v1_id),
        1500
    );
    assert!(!has_commerce_entitlement(&state, buyer_id, pub_id, pkg, &v1_id));

    // 주문 생성 + 결제 승인 ({pub}:{pkg} 경로) -> v1.0.0 및 후속 v1.1.0 모두 권한 유지
    let ord = commerce::handle(
        &make_req(
            HttpMethod::Post,
            &format!("/api/commerce/market/{colon_key}/orders"),
            vec![],
            Some(json!({})),
        ),
        &user_ctx(buyer_id),
        &state.config,
        state.storage.as_ref(),
        state.commerce.as_ref(),
    )
    .expect("create order")
    .expect("matched");
    let order_id = body_json(&ord)["orderId"]
        .as_str()
        .expect("orderId")
        .to_string();
    commerce::handle(
        &make_req(
            HttpMethod::Post,
            "/api/commerce/confirm",
            vec![],
            Some(json!({ "orderId": order_id, "paymentKey": "pk_live_1", "amount": 1500 })),
        ),
        &user_ctx(buyer_id),
        &state.config,
        state.storage.as_ref(),
        state.commerce.as_ref(),
    )
    .expect("confirm");

    let v2 = publish_one(
        &state,
        &ledger,
        &rt,
        pub_id,
        brush_manifest(pkg, "슬래시 없는 브러시 개선", "1.1.0"),
    );
    let v2_id = v2["id"].as_str().expect("v2 id").to_string();
    assert!(has_commerce_entitlement(&state, buyer_id, pub_id, pkg, &v1_id));
    assert!(has_commerce_entitlement(&state, buyer_id, pub_id, pkg, &v2_id));
    let acq_v2 = handle(
        &state,
        &ledger,
        &rt,
        &make_req(
            HttpMethod::Post,
            &format!("/api/creator/marketplace/library/acquisitions/{v2_id}"),
            vec![],
            None,
        ),
        &user_ctx(buyer_id),
    )
    .expect("acquire v2 with colon entitlement")
    .expect("matched");
    assert_eq!(acq_v2.status, 200);

    // filter_verified_purchasers: mock 주문은 미인정, toss DONE 주문은 인정
    let mut snap = DomainState::snapshot(state.commerce.as_ref()).expect("snap");
    assert!(load_verified_purchasers(&state, pub_id, pkg, &v2_id, &[buyer_id.into()]).is_empty());
    snap["orders"][&order_id]["provider"] = json!("toss");
    DomainState::restore(state.commerce.as_ref(), snap).expect("restore toss");
    let verified = load_verified_purchasers(&state, pub_id, pkg, &v2_id, &[buyer_id.into()]);
    assert!(verified.contains(buyer_id));
    assert_eq!(
        state
            .commerce
            .filter_verified_purchasers(&[colon_key.as_str()], &HashSet::from([buyer_id]))
            .len(),
        1
    );
}

#[test]
fn m9a_creator_marketplace_ledger_sealed_at_rest() {
    let db = Arc::new(RustDbStorage::open_in_memory().expect("mem db"));
    let pub_id = "11111111-1111-4111-8111-111111111111";
    seed_rust_db_user(&db, pub_id, "user", "active");

    let cfg = ServerConfig::from_env_map(|_| None).expect("cfg");
    let state = CoreState::try_with_storage(cfg.clone(), db.clone(), db.backend_label())
        .expect("state");
    let rec = publish_one(
        &state,
        &state.creator_marketplace,
        &state.creator_marketplace_attachments,
        pub_id,
        asset_manifest("pub/sealed", "암호화 검증 에셋", "1.0.0"),
    );
    let rid = rec["id"].as_str().expect("rid").to_string();

    // 저장소 원시 스냅샷은 평문 JSON 객체가 아닌 AES-256-GCM 봉인 문자열이어야 함
    let raw = db
        .domain_store()
        .expect("domain store")
        .load("creator_marketplace")
        .expect("load")
        .expect("snapshot exists");
    assert!(matches!(raw.payload, Value::String(_)));
    let raw_str = raw.payload.as_str().expect("sealed string");
    assert!(!raw_str.contains("암호화 검증 에셋"));

    // 잘못된 세션 시크릿으로는 복호화 실패(fail-closed)
    let mut wrong_cfg = cfg.clone();
    wrong_cfg.auth_session_secret.push('x');
    assert!(CoreState::try_with_storage(wrong_cfg, db.clone(), db.backend_label()).is_err());

    // 올바른 시크릿으로 재수화 시 게시 리소스 복원 확인
    let restored = CoreState::try_with_storage(cfg, db.clone(), db.backend_label())
        .expect("rehydrate ok");
    let fetched = handle(
        &restored,
        &restored.creator_marketplace,
        &restored.creator_marketplace_attachments,
        &make_req(
            HttpMethod::Get,
            &format!("/api/creator/marketplace/resources/{rid}"),
            vec![],
            None,
        ),
        &anon_ctx(),
    )
    .expect("fetched")
    .expect("matched");
    assert_eq!(fetched.status, 200);
    assert_eq!(body_json(&fetched)["name"], "암호화 검증 에셋");
}

#[test]
fn l5_recommendations_atomic_idempotency_conflict_and_same_hash_replay() {
    let (state, ledger, rt) = setup_env();
    let pub_id = "11111111-1111-4111-8111-111111111111";
    let buyer_id = "22222222-2222-4222-8222-222222222222";
    let rec = publish_one(
        &state,
        &ledger,
        &rt,
        pub_id,
        asset_manifest("pub/l5", "멱등 추천 에셋", "1.0.0"),
    );
    let rid = rec["id"].as_str().expect("rid").to_string();
    let rhash = rec["manifestHash"].as_str().expect("hash").to_string();

    // 1) 동시 쓰기 경쟁에서 다른 request_hash가 먼저 커밋되면 덮어쓰지 않고 409 Conflict
    let idem_conflict = random_uuid_v4();
    let conflict_key = format!("{buyer_id}:{idem_conflict}");
    let req_conflict = make_req(
        HttpMethod::Post,
        "/api/creator/marketplace/resources/recommendations",
        vec![("idempotency-key", &idem_conflict)],
        Some(json!({
            "brief": "경쟁 요청 B",
            "filters": {},
            "dataClass": "public",
            "transmissionConfirmed": true,
        })),
    );
    let err = execute_recommendation_with(
        &state,
        &ledger,
        &req_conflict,
        &user_ctx(buyer_id),
        |_brief, cands| {
            let mut g = ledger.lock().expect("lock");
            g.recommendation_cache.insert(
                conflict_key.clone(),
                CachedRecommendationRecord {
                    key: conflict_key.clone(),
                    request_hash: "0".repeat(64),
                    candidate_hashes: BTreeMap::from([(rid.clone(), rhash.clone())]),
                    response: json!({ "source": "ai", "provider": "winner_a", "items": [] }),
                    created_at_ms: unix_timestamp_ms(),
                },
            );
            Ok(AiRecommendationCompletion {
                provider: "loser_b".into(),
                model: "test-model".into(),
                content: json!({
                    "items": [{ "id": cands[0].id, "reason": "후보 추천 사유예요." }]
                })
                .to_string(),
            })
        },
    )
    .expect_api_err("atomic idempotency conflict 409");
    assert_eq!(err.status, 409);
    assert_eq!(err.body["code"], "MARKET_AI_IDEMPOTENCY_CONFLICT");
    assert_eq!(
        ledger.lock().expect("lock").recommendation_cache[&conflict_key].response["provider"],
        "winner_a"
    );

    // 2) 동시 쓰기 경쟁에서 동일한 request_hash가 먼저 커밋되면 기존 캐시 응답을 그대로 반환
    let idem_same = random_uuid_v4();
    let same_key = format!("{buyer_id}:{idem_same}");
    let same_body = json!({
        "brief": "동일 동시 요청",
        "filters": {},
        "dataClass": "public",
        "transmissionConfirmed": true,
    });
    let expected_hash = sha256_hex(
        json!({
            "brief": "동일 동시 요청",
            "filters": same_body.get("filters"),
            "dataClass": "public",
        })
        .to_string()
        .as_bytes(),
    );
    let req_same = make_req(
        HttpMethod::Post,
        "/api/creator/marketplace/resources/recommendations",
        vec![("idempotency-key", &idem_same)],
        Some(same_body),
    );
    let replay = execute_recommendation_with(
        &state,
        &ledger,
        &req_same,
        &user_ctx(buyer_id),
        |_brief, cands| {
            let mut g = ledger.lock().expect("lock");
            g.recommendation_cache.insert(
                same_key.clone(),
                CachedRecommendationRecord {
                    key: same_key.clone(),
                    request_hash: expected_hash.clone(),
                    candidate_hashes: BTreeMap::from([(rid.clone(), rhash.clone())]),
                    response: json!({
                        "source": "ai",
                        "candidateCount": 1,
                        "provider": "concurrent_winner",
                        "model": "winner-model",
                        "items": [],
                    }),
                    created_at_ms: unix_timestamp_ms(),
                },
            );
            Ok(AiRecommendationCompletion {
                provider: "second_caller".into(),
                model: "second-model".into(),
                content: json!({
                    "items": [{ "id": cands[0].id, "reason": "두 번째 호출 결과예요." }]
                })
                .to_string(),
            })
        },
    )
    .expect("same-hash replay returns existing cached response");
    assert_eq!(replay.status, 200);
    assert_eq!(body_json(&replay)["provider"], "concurrent_winner");
}

#[test]
fn commerce_marketplace_release_uuid_resource_id_parity_and_wal_backfill() {
    let (state, _ledger, _rt) = setup_env();
    let buyer_id = "22222222-2222-4222-8222-222222222222";
    state
        .storage
        .set_app_config(AppConfigRecord {
            monetization_enabled: true,
            billing_mode: "paid".into(),
            ..AppConfigRecord::default()
        })
        .expect("paid mode");

    let starter_id = &starter_catalog::all_starters()[0].id;
    assert_eq!(
        commerce::resolve_marketplace_release_uuid(starter_id),
        Some(starter_id.clone())
    );
    assert_eq!(commerce::resolve_marketplace_release_uuid("title-77"), None);
    assert_eq!(
        commerce::resolve_marketplace_release_uuid("usr-a:ink-pack"),
        None
    );

    // 1) 스타터 UUID quote / order / idempotent replay / confirm / orders 모두 resourceId 포함
    let quote = commerce::handle(
        &make_req(
            HttpMethod::Get,
            &format!("/api/commerce/market/{starter_id}/quote"),
            vec![],
            None,
        ),
        &user_ctx(buyer_id),
        &state.config,
        state.storage.as_ref(),
        state.commerce.as_ref(),
    )
    .expect("quote")
    .expect("matched");
    assert_eq!(body_json(&quote)["resourceId"], json!(starter_id));

    let idem_hdr = vec![("idempotency-key", "idem-starter-order-1")];
    let ord = commerce::handle(
        &make_req(
            HttpMethod::Post,
            &format!("/api/commerce/market/{starter_id}/orders"),
            idem_hdr.clone(),
            Some(json!({})),
        ),
        &user_ctx(buyer_id),
        &state.config,
        state.storage.as_ref(),
        state.commerce.as_ref(),
    )
    .expect("order")
    .expect("matched");
    let ord_json = body_json(&ord);
    let order_id = ord_json["orderId"].as_str().expect("orderId").to_string();
    assert_eq!(ord_json["resourceId"], json!(starter_id));
    assert_eq!(ord_json["order"]["resourceId"], json!(starter_id));

    let ord_replay = commerce::handle(
        &make_req(
            HttpMethod::Post,
            &format!("/api/commerce/market/{starter_id}/orders"),
            idem_hdr,
            Some(json!({})),
        ),
        &user_ctx(buyer_id),
        &state.config,
        state.storage.as_ref(),
        state.commerce.as_ref(),
    )
    .expect("replay")
    .expect("matched");
    assert_eq!(body_json(&ord_replay)["resourceId"], json!(starter_id));
    assert_eq!(body_json(&ord_replay)["order"]["resourceId"], json!(starter_id));

    let confirmed = commerce::handle(
        &make_req(
            HttpMethod::Post,
            "/api/commerce/confirm",
            vec![],
            Some(json!({ "orderId": order_id, "paymentKey": "pk_starter_1", "amount": 300 })),
        ),
        &user_ctx(buyer_id),
        &state.config,
        state.storage.as_ref(),
        state.commerce.as_ref(),
    )
    .expect("confirm")
    .expect("matched");
    assert_eq!(body_json(&confirmed)["resourceId"], json!(starter_id));
    assert_eq!(body_json(&confirmed)["order"]["resourceId"], json!(starter_id));

    // 2) 비-UUID titleId는 resourceId 생략 (기존 상거래 호환 유지)
    let non_uuid_quote = commerce::handle(
        &make_req(HttpMethod::Get, "/api/commerce/market/title-77/quote", vec![], None),
        &user_ctx(buyer_id),
        &state.config,
        state.storage.as_ref(),
        state.commerce.as_ref(),
    )
    .expect("non-uuid quote")
    .expect("matched");
    assert!(body_json(&non_uuid_quote).get("resourceId").is_none());

    // 3) 구형 WAL 스냅샷(resourceId 누락) 복원 시 UUID 주문만 자동 복구
    let mut snap = DomainState::snapshot(state.commerce.as_ref()).expect("snap");
    snap["orders"][&order_id]
        .as_object_mut()
        .expect("order obj")
        .remove("resourceId");
    DomainState::restore(state.commerce.as_ref(), snap).expect("restore legacy snap");

    let listed = commerce::handle(
        &make_req(HttpMethod::Get, "/api/commerce/orders", vec![], None),
        &user_ctx(buyer_id),
        &state.config,
        state.storage.as_ref(),
        state.commerce.as_ref(),
    )
    .expect("orders")
    .expect("matched");
    assert_eq!(body_json(&listed)["orders"][0]["resourceId"], json!(starter_id));
}
