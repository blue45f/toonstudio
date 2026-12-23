#![forbid(unsafe_code)]
//! 창작자 마켓플레이스 카탈로그·출시·신고·모더레이션·라이브러리·AI 추천 종합 단위 테스트.

use std::sync::{Arc, Mutex};

use bytes::Bytes;
use serde_json::{json, Value};

use super::semver_and_canon::canonicalize_json;
use super::*;
use crate::aes_gcm::VerifiedSession;
use crate::config::ServerConfig;
use crate::crypto::sha256_hex;
use crate::http_types::{parse_request_target, HttpMethod, HttpRequest, HttpResponse, ResponseBody};
use crate::routes::domain_store::Ledger;
use crate::routes::CoreState;
use crate::security_middleware::RequestContext;
use crate::storage::{CoreStorage, InMemoryStorage};
use crate::storage_types::UserRecord;

pub(super) fn seed_user(storage: &InMemoryStorage, id: &str, role: &str, status: &str) {
    storage
        .create_user(UserRecord {
            id: id.into(),
            email: format!("{id}@example.test"),
            name: Some(format!("작가-{id}")),
            image: None,
            avatar: String::new(),
            role: role.into(),
            status: status.into(),
            password_hash: None,
            email_verified_at: Some("2026-01-01T00:00:00.000Z".into()),
            session_version: 1,
            linked_providers: Default::default(),
            created_at: "2026-01-15T00:00:00.000Z".into(),
            bio: None,
            creator_role_profile: None,
            region_settings: None,
            deleted_at: None,
        })
        .expect("seed user");
}

pub(super) fn setup_env() -> (
    CoreState,
    Mutex<CreatorMarketplaceLedger>,
    CreatorMarketplaceAttachmentRuntime,
) {
    let storage = Arc::new(InMemoryStorage::new());
    seed_user(&storage, "11111111-1111-4111-8111-111111111111", "user", "active");
    seed_user(&storage, "22222222-2222-4222-8222-222222222222", "user", "active");
    seed_user(&storage, "33333333-3333-4333-8333-333333333333", "user", "active");
    seed_user(&storage, "44444444-4444-4444-8444-444444444444", "operator", "active");
    seed_user(&storage, "55555555-5555-4555-8555-555555555555", "admin", "active");
    seed_user(&storage, "66666666-6666-4666-8666-666666666666", "user", "suspended");
    let state = CoreState::with_storage(
        ServerConfig::from_env_map(|_| None).expect("config"),
        storage,
        "in-memory",
    );
    (
        state,
        Mutex::new(CreatorMarketplaceLedger::default()),
        CreatorMarketplaceAttachmentRuntime::new(),
    )
}

pub(super) fn anon_ctx() -> RequestContext {
    RequestContext {
        request_id: "req-market-test".into(),
        auth_user: None,
        auth_source: None,
    }
}

pub(super) fn user_ctx(id: &str) -> RequestContext {
    RequestContext {
        request_id: "req-market-test".into(),
        auth_user: Some(VerifiedSession {
            user_id: id.into(),
            session_version: 1,
            expires_at_ms: 9_999_999_999_999,
        }),
        auth_source: None,
    }
}

pub(super) fn make_req(
    method: HttpMethod,
    target: &str,
    headers: Vec<(&str, &str)>,
    body: Option<Value>,
) -> HttpRequest {
    let (path, normalized_lower_path, raw_query, query) = parse_request_target(target);
    let raw_body = body
        .map(|v| Bytes::from(serde_json::to_vec(&v).expect("ser")))
        .unwrap_or_default();
    HttpRequest {
        method,
        raw_target: target.into(),
        path,
        normalized_lower_path,
        raw_query,
        query,
        headers: headers
            .into_iter()
            .map(|(k, v)| (k.to_ascii_lowercase(), v.to_string()))
            .collect(),
        body: raw_body,
    }
}

pub(super) trait HandleResultExt {
    fn expect_api_err(self, label: &str) -> ApiError;
}

impl HandleResultExt for Result<Option<HttpResponse>, ApiError> {
    fn expect_api_err(self, label: &str) -> ApiError {
        match self {
            Err(err) => err,
            Ok(Some(res)) => panic!("{label}: expected ApiError, got HTTP {}", res.status),
            Ok(None) => panic!("{label}: expected ApiError, got None"),
        }
    }
}

impl HandleResultExt for Result<HttpResponse, ApiError> {
    fn expect_api_err(self, label: &str) -> ApiError {
        match self {
            Err(err) => err,
            Ok(res) => panic!("{label}: expected ApiError, got HTTP {}", res.status),
        }
    }
}

pub(super) fn body_json(res: &HttpResponse) -> Value {
    let ResponseBody::Bytes(ref b) = res.body else {
        panic!("expected bytes body");
    };
    serde_json::from_slice(b).expect("valid json")
}

pub(super) fn header_val<'a>(res: &'a HttpResponse, name: &str) -> Option<&'a str> {
    res.headers
        .iter()
        .find(|(k, _)| k.eq_ignore_ascii_case(name))
        .map(|(_, v)| v.as_str())
}

pub(super) fn brush_manifest(pkg: &str, name: &str, ver: &str) -> Value {
    let payload = json!({
        "schemaVersion": 1,
        "resourceKind": "brush",
        "runtime": "studio-brush-v1",
        "definition": { "snapshot": { "presetId": "ink-pen", "size": 6 } },
    });
    let canon = canonicalize_json(&payload).expect("canon");
    let hash = sha256_hex(canon.as_bytes());
    json!({
        "schemaVersion": 1,
        "packageId": pkg,
        "name": name,
        "description": "웹툰 선화용 브러시 세트",
        "kind": "brush",
        "resourceVersion": ver,
        "minimumStudioVersion": "0.1.0",
        "tags": ["브러시", "선화", "잉크"],
        "license": "cc0-1.0",
        "attributionText": "",
        "containsAi": false,
        "rightsConfirmed": true,
        "provenance": { "origin": "original", "authoredByPublisher": true },
        "compatibility": { "engines": ["canvas2d"] },
        "entries": [{
            "id": format!("{pkg}/main"),
            "kind": "brush",
            "name": "선화 펜",
            "delivery": {
                "mode": "portable-json",
                "mediaType": "application/vnd.toonstudio.brush+json",
                "payload": payload,
                "byteSize": canon.len(),
                "sha256": hash,
            },
        }],
    })
}

pub(super) fn asset_manifest(pkg: &str, name: &str, ver: &str) -> Value {
    let hash_input = json!({
        "mode": "builtin-ref",
        "runtimeRef": "studio-asset:panel-frame-base",
    });
    let canon = canonicalize_json(&hash_input).expect("canon");
    let hash = sha256_hex(canon.as_bytes());
    json!({
        "schemaVersion": 1,
        "packageId": pkg,
        "name": name,
        "description": "웹툰 교실 배경 에셋",
        "kind": "asset",
        "resourceVersion": ver,
        "minimumStudioVersion": "0.1.0",
        "tags": ["교실", "배경"],
        "license": "cc-by-4.0",
        "attributionText": "원작자 표기",
        "containsAi": false,
        "rightsConfirmed": true,
        "provenance": { "origin": "original", "authoredByPublisher": true },
        "compatibility": { "engines": ["canvas2d", "three"] },
        "entries": [{
            "id": format!("{pkg}/main"),
            "kind": "asset",
            "name": "배경 에셋",
            "delivery": {
                "mode": "builtin-ref",
                "runtimeRef": "studio-asset:panel-frame-base",
                "byteSize": 0,
                "sha256": hash,
            },
        }],
    })
}

pub(super) fn publish_one(
    state: &CoreState,
    ledger: &Mutex<CreatorMarketplaceLedger>,
    runtime: &CreatorMarketplaceAttachmentRuntime,
    publisher_id: &str,
    manifest: Value,
) -> Value {
    let req = make_req(
        HttpMethod::Post,
        "/api/creator/marketplace/resources",
        vec![],
        Some(manifest),
    );
    let res = handle(state, ledger, runtime, &req, &user_ctx(publisher_id))
        .expect("publish ok")
        .expect("matched");
    assert_eq!(res.status, 201);
    body_json(&res)
}

#[test]
fn route_matching_reserved_social_ids_and_ledger_validity() {
    assert!(matches_path("/api/creator/marketplace"));
    assert!(matches_path("/api/creator/marketplace/resources"));
    assert!(matches_path("/api/creator-marketplace/library"));
    assert!(!matches_path("/api/creator/resources"));
    assert!(!matches_path("/api/creator/marketplace-extra"));

    assert!(is_market_social_reserved_id("toonspectrum:market-package:abc"));
    assert!(is_market_social_reserved_id("market-comment:123"));
    assert!(is_market_social_reserved_id("market-review:456"));
    assert!(!is_market_social_reserved_id("title-123"));

    let mut ledger = CreatorMarketplaceLedger::default();
    assert!(ledger.valid());
    ledger.package_moderation.insert(
        "bad".into(),
        types::PackageModerationRecord {
            publisher_id: "p".into(),
            package_id: "k".into(),
            state: "hidden".into(),
            revision: 0,
            hidden_at_ms: None,
            current_decision_id: None,
            updated_at_ms: 1,
        },
    );
    assert!(!ledger.valid());
}

#[test]
fn publish_gates_semver_progression_delist_relist_and_alias_routing() {
    let (state, ledger, rt) = setup_env();
    let pub_id = "11111111-1111-4111-8111-111111111111";

    // 미인증 게시 차단 -> 403
    let unauth = handle(
        &state,
        &ledger,
        &rt,
        &make_req(
            HttpMethod::Post,
            "/api/creator/marketplace/resources",
            vec![],
            Some(brush_manifest("pub/pen", "잉크 펜", "1.0.0")),
        ),
        &anon_ctx(),
    )
    .expect_api_err("unauth publish");
    assert_eq!(unauth.status, 403);

    // CC BY 출처 누락 -> 400
    let mut bad_cc = asset_manifest("pub/cc", "출처 누락", "1.0.0");
    bad_cc["attributionText"] = json!("");
    let err = handle(
        &state,
        &ledger,
        &rt,
        &make_req(
            HttpMethod::Post,
            "/api/creator/marketplace/resources",
            vec![],
            Some(bad_cc),
        ),
        &user_ctx(pub_id),
    )
    .expect_api_err("cc-by attribution required");
    assert_eq!(err.status, 400);

    // permissive + toonspectrum-standard 및 toonstudio-standard 금지 -> 400
    for forbidden_license in ["toonspectrum-standard", "toonstudio-standard"] {
        let mut bad_perm = brush_manifest("pub/perm", "외부 출처", "1.0.0");
        bad_perm["license"] = json!(forbidden_license);
        bad_perm["provenance"] = json!({
            "origin": "permissive",
            "authoredByPublisher": false,
            "sourceName": "Upstream Pack",
            "sourceUrl": "https://example.test/pack",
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
                Some(bad_perm),
            ),
            &user_ctx(pub_id),
        )
        .expect_api_err("permissive standard forbidden");
        assert_eq!(err.status, 400);
        assert_eq!(err.body["code"], "creator_marketplace_manifest_invalid");
    }

    // original + toonstudio-standard 허용 -> 201
    let mut orig_std = brush_manifest("pub/std-orig", "표준 라이선스 펜", "1.0.0");
    orig_std["license"] = json!("toonstudio-standard");
    let orig_std_res = publish_one(&state, &ledger, &rt, pub_id, orig_std);
    assert_eq!(orig_std_res["license"], "toonstudio-standard");

    // 정상 게시 1.0.0 -> 201
    let first = publish_one(&state, &ledger, &rt, pub_id, brush_manifest("pub/pen", "잉크 펜", "1.0.0"));
    let id_first = first["id"].as_str().expect("id").to_string();
    assert_eq!(first["isOwner"], true);
    assert!(first.get("rightsConfirmed").is_none());

    // 동일 우선순위(빌드 메타만 다름) -> 409 equivocation
    let eq_err = handle(
        &state,
        &ledger,
        &rt,
        &make_req(
            HttpMethod::Post,
            "/api/creator/marketplace/resources",
            vec![],
            Some(brush_manifest("pub/pen", "잉크 펜", "1.0.0+build.2")),
        ),
        &user_ctx(pub_id),
    )
    .expect_api_err("equivocation");
    assert_eq!(eq_err.status, 409);
    assert_eq!(
        eq_err.body["code"],
        "creator_marketplace_resource_version_equivocation"
    );

    // 다운그레이드 -> 409 downgrade
    let dg_err = handle(
        &state,
        &ledger,
        &rt,
        &make_req(
            HttpMethod::Post,
            "/api/creator/marketplace/resources",
            vec![],
            Some(brush_manifest("pub/pen", "잉크 펜", "0.9.9")),
        ),
        &user_ctx(pub_id),
    )
    .expect_api_err("downgrade");
    assert_eq!(dg_err.status, 409);
    assert_eq!(
        dg_err.body["code"],
        "creator_marketplace_resource_version_downgrade"
    );

    // 1.1.0 정상 승격
    let second = publish_one(&state, &ledger, &rt, pub_id, brush_manifest("pub/pen", "잉크 펜 개선", "1.1.0"));
    let id_second = second["id"].as_str().expect("id").to_string();

    // 비헤드 재등록 -> 409 non-head
    let relist_old = handle(
        &state,
        &ledger,
        &rt,
        &make_req(
            HttpMethod::Post,
            &format!("/api/creator/marketplace/resources/{id_first}/relist"),
            vec![],
            None,
        ),
        &user_ctx(pub_id),
    )
    .expect_api_err("non-head relist");
    assert_eq!(relist_old.status, 409);
    assert_eq!(relist_old.body["code"], "creator_marketplace_relist_non_head");

    // 헤드 삭제(soft-delist) -> 200, identity -> owner-delisted, 단건조회 -> 404
    let del = handle(
        &state,
        &ledger,
        &rt,
        &make_req(
            HttpMethod::Delete,
            &format!("/api/creator-marketplace/resources/{id_second}"),
            vec![],
            None,
        ),
        &user_ctx(pub_id),
    )
    .expect("delist")
    .expect("matched");
    assert_eq!(del.status, 200);
    assert_eq!(body_json(&del)["delisted"], true);

    let ident = handle(
        &state,
        &ledger,
        &rt,
        &make_req(
            HttpMethod::Get,
            &format!("/api/creator/marketplace/resources/identity/{id_second}"),
            vec![],
            None,
        ),
        &anon_ctx(),
    )
    .expect("ident")
    .expect("matched");
    assert_eq!(body_json(&ident)["availability"], "owner-delisted");

    let hidden_get = handle(
        &state,
        &ledger,
        &rt,
        &make_req(
            HttpMethod::Get,
            &format!("/api/creator/marketplace/resources/{id_second}"),
            vec![],
            None,
        ),
        &anon_ctx(),
    )
    .expect_api_err("delisted not visible");
    assert_eq!(hidden_get.status, 404);

    // 헤드 재등록 -> 200 OK
    let relist = handle(
        &state,
        &ledger,
        &rt,
        &make_req(
            HttpMethod::Post,
            &format!("/api/creator/marketplace/resources/{id_second}/relist"),
            vec![],
            None,
        ),
        &user_ctx(pub_id),
    )
    .expect("relist")
    .expect("matched");
    assert_eq!(relist.status, 200);
    assert_eq!(body_json(&relist)["changed"], true);

    // 공개 이력 & 소유 이력/헤드/mine 조회
    let hist = handle(
        &state,
        &ledger,
        &rt,
        &make_req(
            HttpMethod::Get,
            &format!("/api/creator/marketplace/resources/history/{id_second}?limit=1"),
            vec![],
            None,
        ),
        &anon_ctx(),
    )
    .expect("history")
    .expect("matched");
    let hj = body_json(&hist);
    assert_eq!(hj["items"].as_array().expect("arr").len(), 1);
    assert_eq!(hj["hasMore"], true);
    assert_eq!(hj["nextCursor"], 2);

    let owned_heads = handle(
        &state,
        &ledger,
        &rt,
        &make_req(HttpMethod::Get, "/api/creator/marketplace/resources/mine/heads", vec![], None),
        &user_ctx(pub_id),
    )
    .expect("owned heads")
    .expect("matched");
    assert_eq!(body_json(&owned_heads)["items"].as_array().expect("arr").len(), 2);

    let owned_hist = handle(
        &state,
        &ledger,
        &rt,
        &make_req(
            HttpMethod::Get,
            "/api/creator/marketplace/resources/mine/history?packageId=pub/pen",
            vec![],
            None,
        ),
        &user_ctx(pub_id),
    )
    .expect("owned history")
    .expect("matched");
    assert_eq!(body_json(&owned_hist)["items"].as_array().expect("arr").len(), 2);

    let mine = handle(
        &state,
        &ledger,
        &rt,
        &make_req(HttpMethod::Get, "/api/creator/marketplace/resources/mine", vec![], None),
        &user_ctx(pub_id),
    )
    .expect("mine")
    .expect("matched");
    assert_eq!(body_json(&mine)["items"][0]["isOwner"], true);
}

#[test]
fn catalog_sorting_cursors_and_query_hash_mismatch() {
    let (state, ledger, rt) = setup_env();
    let pub_id = "11111111-1111-4111-8111-111111111111";

    let _a = publish_one(&state, &ledger, &rt, pub_id, brush_manifest("pub/a", "가나다 펜", "1.0.0"));
    let _b = publish_one(&state, &ledger, &rt, pub_id, brush_manifest("pub/b", "나비 브러시", "1.0.0"));
    let _c = publish_one(&state, &ledger, &rt, pub_id, asset_manifest("pub/c", "다락방 교실", "1.0.0"));

    // search 없이 relevance -> 400
    let rel_err = handle(
        &state,
        &ledger,
        &rt,
        &make_req(
            HttpMethod::Get,
            "/api/creator/marketplace/resources?sort=relevance",
            vec![],
            None,
        ),
        &anon_ctx(),
    )
    .expect_api_err("relevance requires search");
    assert_eq!(rel_err.status, 400);

    // nameAsc 이진 커서 페이지네이션 왕복 (테스트 발행자 기준)
    let p1 = handle(
        &state,
        &ledger,
        &rt,
        &make_req(
            HttpMethod::Get,
            &format!("/api/creator/marketplace/resources?publisher={pub_id}&sort=nameAsc&limit=2"),
            vec![],
            None,
        ),
        &anon_ctx(),
    )
    .expect("p1")
    .expect("matched");
    let j1 = body_json(&p1);
    assert_eq!(j1["items"][0]["name"], "가나다 펜");
    assert_eq!(j1["items"][1]["name"], "나비 브러시");
    let cur = j1["nextCursor"].as_str().expect("cursor");

    let p2 = handle(
        &state,
        &ledger,
        &rt,
        &make_req(
            HttpMethod::Get,
            &format!(
                "/api/creator/marketplace/resources?publisher={pub_id}&sort=nameAsc&limit=2&cursor={cur}"
            ),
            vec![],
            None,
        ),
        &anon_ctx(),
    )
    .expect("p2")
    .expect("matched");
    let j2 = body_json(&p2);
    assert_eq!(j2["items"].as_array().expect("arr").len(), 1);
    assert_eq!(j2["items"][0]["name"], "다락방 교실");

    // queryHash 불일치(다른 sort에 동일 cursor) -> 400
    let bad_cur = handle(
        &state,
        &ledger,
        &rt,
        &make_req(
            HttpMethod::Get,
            &format!(
                "/api/creator/marketplace/resources?publisher={pub_id}&sort=nameDesc&limit=2&cursor={cur}"
            ),
            vec![],
            None,
        ),
        &anon_ctx(),
    )
    .expect_api_err("cursor mismatch");
    assert_eq!(bad_cur.status, 400);
    assert_eq!(bad_cur.body["code"], "creator_marketplace_cursor_invalid");

    // 초성 검색 + 관련도 정렬 + priceAsc 집계 커서
    let search_res = handle(
        &state,
        &ledger,
        &rt,
        &make_req(
            HttpMethod::Get,
            &format!(
                "/api/creator/marketplace/resources?publisher={pub_id}&search=%E3%84%B1%E3%85%85&sort=relevance"
            ),
            vec![],
            None,
        ),
        &anon_ctx(),
    )
    .expect("choseong")
    .expect("matched");
    assert_eq!(body_json(&search_res)["items"][0]["name"], "다락방 교실");

    let price_res = handle(
        &state,
        &ledger,
        &rt,
        &make_req(
            HttpMethod::Get,
            "/api/creator/marketplace/resources?sort=priceAsc&limit=1",
            vec![],
            None,
        ),
        &anon_ctx(),
    )
    .expect("priceAsc")
    .expect("matched");
    let pj = body_json(&price_res);
    assert_eq!(pj["items"][0]["catalog"]["priceKrw"], 0);
    assert!(pj["nextCursor"].as_str().is_some());
}
