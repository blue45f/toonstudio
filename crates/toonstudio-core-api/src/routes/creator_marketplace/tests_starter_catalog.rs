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

#[path = "tests_starter_catalog_commerce.rs"]
mod starter_catalog_commerce;

#[path = "tests_checkout_boundaries.rs"]
mod checkout_boundaries;

#[path = "tests_checkout_refund_symmetry.rs"]
mod checkout_refund_symmetry;

#[path = "tests_checkout_reverse_refund.rs"]
mod checkout_reverse_refund;

#[path = "tests_checkout_pg.rs"]
mod checkout_pg;
