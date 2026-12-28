#![forbid(unsafe_code)]
//! 창작자 마켓플레이스 PG17 라우트 매칭·fail-closed 503·RBAC·402/422/502/409 오류 매핑·R2 레댁션 테스트.

use serde_json::json;

use super::pg17::{
    handle, map_pg_rw_err, match_route, require_pg17_user_401, require_pg17_user_403, MarketRoute,
};
use super::pg17_attachments::R2ReviewImageStorage;
use super::tests::{anon_ctx, make_req, setup_env, user_ctx};
use super::{matches_path, split_subpath, CACHE_PRIVATE_NO_STORE};
use crate::crypto::sha256_hex;
use crate::http_types::HttpMethod;
use crate::pg_rw::creator_marketplace::{
    recommendations as pg_rec, review_curation as pg_cur,
};
use crate::pg_rw::PgRwError;
use crate::security_middleware::ApiError;

fn hdr<'a>(err: &'a ApiError, name: &str) -> Option<&'a str> {
    err.headers
        .iter()
        .find(|(k, _)| k.eq_ignore_ascii_case(name))
        .map(|(_, v)| v.as_str())
}

fn expect_err<T>(res: Result<Option<T>, ApiError>, label: &str) -> ApiError {
    match res {
        Err(e) => e,
        Ok(Some(_)) => panic!("{label}: expected ApiError, got Ok(Some(_))"),
        Ok(None) => panic!("{label}: expected ApiError, got Ok(None)"),
    }
}

#[test]
fn route_matching_collapses_slashes_and_preserves_id_case() {
    let rid = "11111111-2222-4333-8444-AaBbCcDdEeFf";
    let aid = "99999999-8888-4777-8666-FfEeDdCcBbAa";
    let cases = [
        (HttpMethod::Get, "//api//CREATOR//MARKETPLACE//RESOURCES", MarketRoute::ListPublic),
        (HttpMethod::Post, "//api//creator-marketplace//RESOURCES", MarketRoute::Publish),
        (HttpMethod::Post, "//api//creator//marketplace//resources//recommendations", MarketRoute::Recommendations),
        (HttpMethod::Get, "//api//creator//marketplace//resources//moderation", MarketRoute::ListModeration),
        (HttpMethod::Patch, &format!("//api//creator//marketplace//resources//moderation//reports//{rid}"), MarketRoute::DismissOrphanReport(rid)),
        (HttpMethod::Get, "//api//creator//marketplace//resources//mine", MarketRoute::ListMine),
        (HttpMethod::Get, "//api//creator//marketplace//resources//mine//heads", MarketRoute::ListOwnedHeads),
        (HttpMethod::Get, "//api//creator//marketplace//resources//mine//history", MarketRoute::ListOwnedHistory),
        (HttpMethod::Get, &format!("//api//creator//marketplace//resources//identity//{rid}"), MarketRoute::GetIdentity(rid)),
        (HttpMethod::Get, &format!("//api//creator//marketplace//resources//history//{rid}"), MarketRoute::GetPublicHistory(rid)),
        (HttpMethod::Get, &format!("//api//creator//marketplace//resources//{rid}"), MarketRoute::GetById(rid)),
        (HttpMethod::Delete, &format!("//api//creator-marketplace//resources//{rid}"), MarketRoute::DeleteOwned(rid)),
        (HttpMethod::Post, &format!("//api//creator//marketplace//resources//{rid}//report"), MarketRoute::Report(rid)),
        (HttpMethod::Post, &format!("//api//creator//marketplace//resources//{rid}//relist"), MarketRoute::RelistOwned(rid)),
        (HttpMethod::Patch, &format!("//api//creator//marketplace//resources//{rid}//moderation"), MarketRoute::ModerateResource(rid)),
        (HttpMethod::Get, &format!("//api//creator//marketplace//resources//{rid}//social"), MarketRoute::GetSocial(rid)),
        (HttpMethod::Post, &format!("//api//creator//marketplace//resources//{rid}//comments"), MarketRoute::CreateComment(rid)),
        (HttpMethod::Delete, &format!("//api//creator//marketplace//resources//{rid}//comments//{aid}"), MarketRoute::DeleteComment(rid, aid)),
        (HttpMethod::Post, &format!("//api//creator//marketplace//resources//{rid}//comments//{aid}//like"), MarketRoute::ToggleCommentLike(rid, aid)),
        (HttpMethod::Put, &format!("//api//creator//marketplace//resources//{rid}//review"), MarketRoute::UpsertReview(rid)),
        (HttpMethod::Delete, &format!("//api//creator//marketplace//resources//{rid}//review"), MarketRoute::DeleteReview(rid)),
        (HttpMethod::Post, &format!("//api//creator//marketplace//resources//{rid}//reviews//{aid}//helpful"), MarketRoute::ToggleReviewHelpful(rid, aid)),
        (HttpMethod::Post, &format!("//api//creator//marketplace//resources//{rid}//review-attachments//intents"), MarketRoute::CreateAttachmentIntent(rid)),
        (HttpMethod::Put, &format!("//api//creator//marketplace//resources//{rid}//review-attachments//{aid}//content"), MarketRoute::UploadAttachmentContent(rid, aid)),
        (HttpMethod::Delete, &format!("//api//creator//marketplace//resources//{rid}//review-attachments//{aid}"), MarketRoute::DeleteAttachment(rid, aid)),
        (HttpMethod::Get, &format!("//api//creator//marketplace//resources//{rid}//review-attachments//{aid}//content"), MarketRoute::GetAttachmentContent(rid, aid)),
        (HttpMethod::Get, &format!("//api//creator//marketplace//resources//{rid}//photo-reviews"), MarketRoute::ListPhotoReviews(rid)),
        (HttpMethod::Get, "//api//creator//marketplace//library", MarketRoute::ListLibrary),
        (HttpMethod::Get, &format!("//api//creator//marketplace//library//acquisition-target//{rid}"), MarketRoute::ResolveAcquisitionTarget(rid)),
        (HttpMethod::Post, &format!("//api//creator//marketplace//library//acquisitions//{rid}"), MarketRoute::Acquire(rid)),
        (HttpMethod::Post, &format!("//api//creator//marketplace//library//install-confirmations//{rid}"), MarketRoute::ConfirmStudioInstall(rid)),
        (HttpMethod::Patch, &format!("//api//creator//marketplace//library//{rid}"), MarketRoute::SetLibraryArchived(rid)),
        (HttpMethod::Get, &format!("//api//creator//marketplace//reviews//{rid}//curation"), MarketRoute::GetReviewCuration(rid)),
        (HttpMethod::Patch, &format!("//api//creator//marketplace//reviews//{rid}//curation"), MarketRoute::SetReviewCuration(rid)),
    ];
    assert_eq!(cases.len(), 34);
    for (method, path, expected) in cases {
        assert!(matches_path(path), "matches_path failed for {path}");
        let req = make_req(method, path, vec![], None);
        let (low, orig) = split_subpath(&req).expect("split_subpath");
        let low_refs: Vec<&str> = low.iter().map(String::as_str).collect();
        assert_eq!(match_route(&req.method, &low_refs, &orig), Some(expected));
    }
    assert!(!matches_path("//api//creator//marketplace-extra//resources"));
}

#[test]
fn pg17_handlers_fail_closed_503_with_no_store_when_pool_missing() {
    let (state, _ledger, rt) = setup_env();
    let rid = "11111111-1111-4111-8111-111111111111";
    let aid = "22222222-2222-4222-8222-222222222222";
    let endpoints = [
        (HttpMethod::Get, "/api/creator/marketplace/resources".to_string()),
        (HttpMethod::Post, "/api/creator/marketplace/resources".to_string()),
        (HttpMethod::Post, "//api//creator-marketplace//resources//recommendations".to_string()),
        (HttpMethod::Post, format!("/api/creator/marketplace/library/acquisitions/{rid}")),
        (HttpMethod::Patch, format!("/api/creator/marketplace/reviews/{rid}/curation")),
        (HttpMethod::Post, format!("/api/creator/marketplace/resources/{rid}/review-attachments/intents")),
        (HttpMethod::Put, format!("/api/creator/marketplace/resources/{rid}/review-attachments/{aid}/content")),
        (HttpMethod::Get, format!("/api/creator/marketplace/resources/{rid}/photo-reviews")),
    ];
    for (method, path) in endpoints {
        let req = make_req(method, &path, vec![], Some(json!({ "invalid": true })));
        let err = expect_err(handle(&state, &rt, &req, &anon_ctx()), &path);
        assert_eq!(err.status, 503, "{path} must fail closed 503");
        assert_eq!(err.body["code"], "DATABASE_UNAVAILABLE");
        assert_eq!(hdr(&err, "Cache-Control"), Some(CACHE_PRIVATE_NO_STORE));
    }
}

#[test]
fn auth_guards_and_error_mappings_cover_402_422_502_409_and_redaction() {
    let e403 = require_pg17_user_403(&anon_ctx()).expect_err("anon 403");
    assert_eq!(e403.status, 403);
    assert_eq!(hdr(&e403, "Cache-Control"), Some(CACHE_PRIVATE_NO_STORE));
    assert_eq!(require_pg17_user_403(&user_ctx("u\0bad")).expect_err("nul 403").status, 403);

    let e401 = require_pg17_user_401(&anon_ctx(), "MARKET_AI_LOGIN_REQUIRED", "로그인 필요").expect_err("anon 401");
    assert_eq!(e401.status, 401);
    assert_eq!(e401.body["code"], "MARKET_AI_LOGIN_REQUIRED");
    assert_eq!(hdr(&e401, "Cache-Control"), Some(CACHE_PRIVATE_NO_STORE));

    let e402 = map_pg_rw_err(PgRwError::Conflict {
        code: Some("commerce_payment_required".into()),
        message: "결제 필요".into(),
        details: Some(json!({ "statusCode": 402, "amount": 4900, "currency": "KRW", "resourceId": "res-1" })),
    });
    assert_eq!(e402.status, 402);
    assert_eq!(e402.body["code"], "commerce_payment_required");
    assert_eq!(e402.body["amount"], 4900);
    assert_eq!(e402.body["currency"], "KRW");
    assert_eq!(e402.body["resourceId"], "res-1");
    assert_eq!(hdr(&e402, "Cache-Control"), Some(CACHE_PRIVATE_NO_STORE));

    let e422 = map_pg_rw_err(PgRwError::Conflict {
        code: Some(pg_rec::ERR_AI_NO_CANDIDATES.into()),
        message: "후보 없음".into(),
        details: None,
    });
    assert_eq!(e422.status, 422);
    assert_eq!(e422.body["code"], pg_rec::ERR_AI_NO_CANDIDATES);

    let e502 = map_pg_rw_err(PgRwError::Unavailable(pg_rec::ERR_AI_INVALID_RESPONSE.into()));
    assert_eq!(e502.status, 502);
    assert_eq!(e502.body["code"], pg_rec::ERR_AI_INVALID_RESPONSE);

    let e409_ai = map_pg_rw_err(PgRwError::Conflict {
        code: Some(pg_rec::ERR_AI_CATALOG_CHANGED.into()),
        message: "카탈로그 변경".into(),
        details: None,
    });
    assert_eq!(e409_ai.status, 409);
    assert_eq!(e409_ai.body["code"], pg_rec::ERR_AI_CATALOG_CHANGED);

    let e409_cur = map_pg_rw_err(PgRwError::Conflict {
        code: Some(pg_cur::ERR_CURATION_CONFLICT.into()),
        message: "충돌".into(),
        details: Some(json!({ "currentRevision": 3, "objectPath": "secret" })),
    });
    assert_eq!(e409_cur.status, 409);
    assert_eq!(e409_cur.body["currentRevision"], 3);
    assert!(e409_cur.body.get("objectPath").is_none());

    let e403_cur = map_pg_rw_err(PgRwError::Forbidden(pg_cur::ERR_CURATION_FORBIDDEN.into()));
    assert_eq!(e403_cur.status, 403);
    assert_eq!(e403_cur.body["code"], pg_cur::ERR_CURATION_FORBIDDEN);

    let e404_cur = map_pg_rw_err(PgRwError::NotFound(pg_cur::ERR_CURATION_NOT_FOUND.into()));
    assert_eq!(e404_cur.status, 404);
    assert_eq!(e404_cur.body["code"], pg_cur::ERR_CURATION_NOT_FOUND);

    let leaked = map_pg_rw_err(PgRwError::Unavailable(
        "postgres://secret SQLSTATE 42P01 objectPath=a bucket=b paymentKey=pk".into(),
    ));
    assert_eq!(leaked.status, 503);
    let dumped = leaked.body.to_string();
    for (idx, secret) in ["postgres://", "SQLSTATE", "42P01", "objectPath", "bucket", "paymentKey"].iter().enumerate() {
        assert!(!dumped.contains(secret), "leaked forbidden token #{idx}");
    }

    let coded_bad = map_pg_rw_err(PgRwError::BadRequest(
        "creator_marketplace_manifest_invalid: 잘못된 manifest".into(),
    ));
    assert_eq!(coded_bad.status, 400);
    assert_eq!(coded_bad.body["code"], "creator_marketplace_manifest_invalid");

    let raw_bad = map_pg_rw_err(PgRwError::BadRequest("SQLSTATE 23505 postgres://pw".into()));
    assert_eq!(raw_bad.status, 400);
    assert!(!raw_bad.body.to_string().contains("SQLSTATE"));
    assert!(!raw_bad.body.to_string().contains("postgres://"));
}

#[test]
fn r2_review_image_storage_fails_closed_and_redacts_debug() {
    assert!(R2ReviewImageStorage::from_env_map(|_| None).is_none());
    let canonical = "source=cloudflare-r2\nderived=cloudflare-r2\nexport=cloudflare-r2";
    let fp = format!("sha256:{}", sha256_hex(canonical.as_bytes()));
    let env = |enabled: bool, k: &str| match k {
        "MARKET_REVIEW_IMAGES_ENABLED" if enabled => Some("true".into()),
        "PRIVATE_OBJECT_STORAGE_ENABLED" => Some("true".into()),
        "PRIVATE_OBJECT_STORAGE_SOURCE_PROVIDER" => Some("cloudflare-r2".into()),
        "PRIVATE_OBJECT_STORAGE_DERIVED_PROVIDER" => Some("cloudflare-r2".into()),
        "PRIVATE_OBJECT_STORAGE_EXPORT_PROVIDER" => Some("cloudflare-r2".into()),
        "PRIVATE_OBJECT_STORAGE_ROUTING_FINGERPRINT" => Some(fp.clone()),
        "R2_OBJECT_STORAGE_ENABLED" => Some("true".into()),
        "R2_OBJECT_STORAGE_PRIVATE_BUCKETS_CONFIRMED" => Some("true".into()),
        "R2_OBJECT_STORAGE_ENDPOINT" => Some("https://r2-market.example.test".into()),
        "R2_OBJECT_STORAGE_REGION" => Some("auto".into()),
        "R2_OBJECT_STORAGE_ACCESS_KEY_ID" => Some("r2_key_01234567".into()),
        "R2_OBJECT_STORAGE_SECRET_ACCESS_KEY" => Some("r2_secret_0123456789abcdef".into()),
        "R2_OBJECT_STORAGE_DERIVED_BUCKET" => Some("toon-derived-secret".into()),
        "R2_OBJECT_STORAGE_EXPORT_BUCKET" => Some("toon-export".into()),
        _ => None,
    };
    assert!(R2ReviewImageStorage::from_env_map(|k| env(false, k)).is_none());
    let cfg = R2ReviewImageStorage::from_env_map(|k| env(true, k)).expect("valid r2 config");
    let dbg = format!("{cfg:?}");
    for (idx, secret) in [
        "r2-market.example.test",
        "r2_key_01234567",
        "r2_secret_0123456789abcdef",
        "toon-derived-secret",
    ].iter().enumerate() {
        assert!(!dbg.contains(secret), "leaked forbidden value #{idx} in Debug");
    }
    let url = cfg
        .object_url("market-review-images/11111111-1111-4111-8111-111111111111/deadbeef.png")
        .expect("url");
    assert!(url
        .path()
        .ends_with("/market-review-images/11111111-1111-4111-8111-111111111111/deadbeef.png"));
}
