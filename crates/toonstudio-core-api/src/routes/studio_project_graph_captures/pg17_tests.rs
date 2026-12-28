#![forbid(unsafe_code)]
//! `studio-project-graph` 캡처·미디어·고정공유·납품·작업세션 PG17 fail-closed / 슬래시 정규화 /
//! 공개 DTO 비밀 비노출 단위 테스트 (`HttpResponse`에 `unwrap_err`/`expect_err` 미사용).

use bytes::Bytes;
use serde_json::{json, Value};

use super::pg17::{build_internal_object_ref, handle as pg17_handle, parse_preview_cursor};
use super::pg17_deliveries::delivery_public_dto;
use super::pg17_media::{booth_public_dto, voice_public_dto};
use super::pg17_pinned_shares::pinned_share_owner_dto;
use super::pinned_share_guest::{parse_access, ShareAccessKey};
use super::{matches_path, CACHE_PRIVATE_NO_STORE};
use crate::aes_gcm::VerifiedSession;
use crate::config::ServerConfig;
use crate::crypto::unix_timestamp_ms;
use crate::http_types::{parse_request_target, HttpMethod, HttpRequest, HttpResponse};
use crate::pg_rw::studio_project_graph::capture_attestation::CaptureSubjectPin;
use crate::pg_rw::studio_project_graph::capture_preview_objects::{
    classify_completed_preview_capture, ReviewPreviewBatchOutcome,
};
use crate::pg_rw::studio_project_graph::deliveries::ReviewDeliveryPublicRecord;
use crate::pg_rw::studio_project_graph::media_assets::{
    BoothAssetPublicView, PrivateObjectRef, VoiceNotePublicView,
};
use crate::pg_rw::studio_project_graph::shares::PinnedShareRecord;
use crate::routes::admin_production_changes::capture_storage::CONTRACT_PRIVATE_OBJECT_V2;
use crate::routes::CoreState;
use crate::security_middleware::{ApiError, AuthSource, RequestContext};

fn test_state() -> CoreState {
    CoreState::new(ServerConfig::from_env_map(|_| None).unwrap())
}

fn ctx_with(uid: Option<&str>) -> RequestContext {
    RequestContext {
        request_id: "req-cap-pg17".into(),
        auth_user: uid.map(|u| VerifiedSession {
            user_id: u.into(),
            session_version: 1,
            expires_at_ms: unix_timestamp_ms() + 3_600_000,
        }),
        auth_source: uid.map(|_| AuthSource::Header),
    }
}

fn make_req(method: HttpMethod, target: &str, body: Value) -> HttpRequest {
    let (path, normalized_lower_path, raw_query, query) = parse_request_target(target);
    let bytes = if body.is_null() {
        Bytes::new()
    } else {
        Bytes::from(serde_json::to_vec(&body).unwrap())
    };
    HttpRequest {
        method,
        raw_target: target.into(),
        path,
        normalized_lower_path,
        raw_query,
        query,
        headers: Vec::new(),
        body: bytes,
    }
}

fn err_of(r: Result<Option<HttpResponse>, ApiError>) -> ApiError {
    match r {
        Err(e) => e,
        Ok(Some(res)) => panic!("expected Err, got Ok({})", res.status),
        Ok(None) => panic!("expected Err, got Ok(None)"),
    }
}

fn has_header(err: &ApiError, name: &str, value: &str) -> bool {
    err.headers
        .iter()
        .any(|(k, v)| k.eq_ignore_ascii_case(name) && v == value)
}

#[test]
fn matches_path_collapses_double_slashes_and_ignores_keyword_case() {
    for p in [
        "//API//STUDIO-PROJECT-GRAPH//Approved-Cut-Changes/",
        "/api//studio-project-graph/works/WorkA//recording-booth-assets",
        "/api/studio-project-graph//works/WorkA/review-voice-notes//query",
        "/api/studio-project-graph/review-captures//pages/0",
        "/api//studio-project-graph/reviews/RevA//previews",
        "//API//Creator//works/WorkA//pinned-review-shares//sources",
        "/api/creator//pinned-review-shares//VIEW",
        "/api/creator/works/WorkA//review-deliveries//12345678-1234-4234-8234-1234567890ab//issue",
        "/api//creator/works/WorkA//work-sessions//Sess1//operations//Op1",
    ] {
        assert!(matches_path(p), "expected match for {p}");
    }
    for p in [
        "/api/studio-project-graph/unknown",
        "/api/creator/works/w1/other",
        "/api/creator/pinned-review-shares/unknown",
    ] {
        assert!(!matches_path(p), "must not match {p}");
    }
}

#[test]
fn fail_closed_503_with_no_store_across_all_eight_subdomains_when_pg_rw_missing() {
    let state = test_state();
    let ctx = ctx_with(Some("u1"));
    let sample_delivery_id = "12345678-1234-4234-8234-1234567890ab";
    for (idx, (method, path)) in [
        (HttpMethod::Post, "/api/studio-project-graph/approved-cut-changes"),
        (HttpMethod::Post, "/api/studio-project-graph/works/w1/recording-booth-assets/query"),
        (HttpMethod::Post, "/api/studio-project-graph/works/w1/review-voice-notes/query"),
        (HttpMethod::Post, "/api/studio-project-graph/review-captures/prepare"),
        (HttpMethod::Post, "/api/studio-project-graph/review-captures/status"),
        (HttpMethod::Get, "/api/studio-project-graph/reviews/rv1/previews"),
        (HttpMethod::Get, "/api/creator/works/w1/pinned-review-shares"),
        (HttpMethod::Post, "/api/creator/works/w1/pinned-review-shares"),
        (HttpMethod::Post, "/api/creator/works/w1/pinned-review-shares/sources"),
        (HttpMethod::Post, "/api/creator/pinned-review-shares/page"),
        (HttpMethod::Get, "/api/creator/works/w1/review-deliveries"),
        (HttpMethod::Post, "/api/creator/works/w1/review-deliveries"),
        (HttpMethod::Post, &format!("/api/creator/works/w1/review-deliveries/{sample_delivery_id}/issue")),
        (HttpMethod::Post, &format!("/api/creator/works/w1/review-deliveries/{sample_delivery_id}/download")),
        (HttpMethod::Get, "/api/creator/works/w1/work-sessions"),
        (HttpMethod::Post, "/api/creator/works/w1/work-sessions/s1/commands"),
        (HttpMethod::Get, "/api/creator/works/w1/work-sessions/s1/evidence"),
    ]
    .into_iter()
    .enumerate()
    {
        let req = make_req(method, path, json!({}));
        let err = err_of(pg17_handle(&state, &req, &ctx, None));
        assert_eq!(err.status, 503, "expected 503 for route #{idx}");
        assert_eq!(err.body.get("code").and_then(Value::as_str), Some("DATABASE_UNAVAILABLE"));
        assert!(has_header(&err, "cache-control", CACHE_PRIVATE_NO_STORE));
    }
}

#[test]
fn public_dtos_omit_storage_and_secret_fields_and_internal_ref_matches_v2_contract() {
    let forbidden = [
        "objectPath",
        "providerId",
        "objectReference",
        "tokenHash",
        "passwordHash",
        "password_verifier_hash",
        "operationId",
        "requestHash",
        "deleteOperationId",
        "recipientBindingHash",
    ];
    let sha = "a".repeat(64);
    let voice = voice_public_dto(&VoiceNotePublicView {
        id: "n1".into(),
        work_id: "w1".into(),
        subject: json!({ "reviewId": "rv1" }),
        author_user_id: "u1".into(),
        title: "메모".into(),
        transcript: "대사".into(),
        duration_ms: 1_500,
        content_type: "audio/webm".into(),
        byte_length: 128,
        sha256: sha.clone(),
        created_at: "2026-12-27T00:00:00.000Z".into(),
        expires_at: "2027-01-10T00:00:00.000Z".into(),
        deleted_at: None,
        can_delete: true,
    });
    let booth = booth_public_dto(&BoothAssetPublicView {
        id: "b1".into(),
        work_id: "w1".into(),
        author_user_id: "u1".into(),
        name: "테이크 1".into(),
        booth_id: "booth-1".into(),
        duration_ms: 2_000,
        content_type: "audio/webm".into(),
        byte_length: 256,
        sha256: sha.clone(),
        created_at: "2026-12-27T00:00:00.000Z".into(),
        deleted_at: None,
        can_delete: false,
    });
    let share = pinned_share_owner_dto(&PinnedShareRecord {
        id: "12345678-1234-4234-8234-1234567890ab".into(),
        work_id: "w1".into(),
        review_id: "rv1".into(),
        created_by: "u1".into(),
        snapshot: json!({
            "input": {
                "title": "고정 공유",
                "operationId": "87654321-1234-4234-8234-1234567890ab"
            },
            "pages": []
        }),
        snapshot_hash: sha.clone(),
        created_at: "2026-12-27T00:00:00.000Z".into(),
        expires_at: "2027-01-03T00:00:00.000Z".into(),
        revoked_at: None,
    });
    let delivery = delivery_public_dto(
        &ReviewDeliveryPublicRecord {
            id: "12345678-1234-4234-8234-1234567890ab".into(),
            work_id: "w1".into(),
            review_id: "rv1".into(),
            created_by: "u1".into(),
            recipient_user_id: "u2".into(),
            recipient_display_name: Some("검수 수신자".into()),
            source: json!({ "subject": { "reviewId": "rv1" } }),
            source_digest: sha.clone(),
            profile: json!({}),
            profile_digest: sha.clone(),
            rights: json!({}),
            manifest: json!({ "title": "납품본" }),
            manifest_digest: sha.clone(),
            state: "prepared".into(),
            version: 0,
            archive_sha256: None,
            archive_byte_length: None,
            created_at: "2026-12-27T00:00:00.000Z".into(),
            updated_at: "2026-12-27T00:00:00.000Z".into(),
            issued_at: None,
            delivered_at: None,
            accepted_at: None,
            cancelled_at: None,
        },
        None,
    );
    for dto in [&voice, &booth, &share, &delivery] {
        let serialized = dto.to_string();
        for key in forbidden {
            assert!(!serialized.contains(key), "leaked forbidden field {key}: {serialized}");
        }
    }
    let mut delivery_keys: Vec<&str> = delivery.as_object().unwrap().keys().map(String::as_str).collect();
    delivery_keys.sort();
    let mut expected_delivery_keys = vec![
        "contract", "id", "workId", "subject", "title", "sourceDigest", "profile", "profileDigest",
        "rights", "manifest", "manifestDigest", "recipient", "state", "version", "createdBy",
        "createdAt", "issuedAt", "deliveredAt", "acceptedAt", "cancelledAt", "archiveSha256",
        "archiveByteLength", "currentRecipientBinding", "canIssue", "canDownload", "canAccept", "canCancel",
    ];
    expected_delivery_keys.sort();
    assert_eq!(delivery_keys, expected_delivery_keys);
    assert_eq!(delivery["recipient"], json!({ "userId": "u2", "displayName": "검수 수신자" }));
    assert!(delivery.get("reviewId").is_none());
    assert!(delivery.get("updatedAt").is_none());
    assert!(delivery.get("replayed").is_none());
    assert_eq!(delivery["canIssue"], json!(false));
    assert_eq!(delivery["canCancel"], json!(false));

    let mut share_keys: Vec<&str> = share.as_object().unwrap().keys().map(String::as_str).collect();
    share_keys.sort();
    assert_eq!(
        share_keys,
        vec!["createdAt", "decisions", "expiresAt", "feedback", "id", "input", "revokedAt"]
    );
    assert!(share.get("workId").is_none());
    assert!(share.get("reviewId").is_none());

    let internal = build_internal_object_ref(&PrivateObjectRef {
        provider_id: "r2-private".into(),
        purpose: "derived".into(),
        digest: format!("sha256:{sha}"),
        object_path: format!("sha256/aa/{sha}"),
        content_type: "audio/webm".into(),
        byte_length: 256,
    });
    assert_eq!(internal["contractVersion"], json!(CONTRACT_PRIVATE_OBJECT_V2));
    assert_eq!(internal["purpose"], json!("derived"));
    assert_eq!(internal["digest"], json!(format!("sha256:{sha}")));
    assert_eq!(internal["objectPath"], json!(format!("sha256/aa/{sha}")));
    assert_eq!(internal["byteLength"], json!(256));
    assert_eq!(internal["contentType"], json!("audio/webm"));
}

#[test]
fn pinned_share_owner_dto_strips_operation_id_and_parse_access_supports_public_id() {
    let op_id = "87654321-1234-4234-8234-1234567890ab";
    let share_id = "12345678-1234-4234-8234-1234567890ab";
    let dto = pinned_share_owner_dto(&PinnedShareRecord {
        id: share_id.into(),
        work_id: "w1".into(),
        review_id: "rv1".into(),
        created_by: "u1".into(),
        snapshot: json!({
            "input": { "title": "쇼케이스", "purpose": "showcase", "operationId": op_id },
            "pages": []
        }),
        snapshot_hash: "b".repeat(64),
        created_at: "2026-12-27T00:00:00.000Z".into(),
        expires_at: "2027-01-03T00:00:00.000Z".into(),
        revoked_at: None,
    });
    assert!(dto["input"].get("operationId").is_none());
    assert!(dto.get("workId").is_none());
    assert!(dto.get("reviewId").is_none());
    assert!(!dto.to_string().contains(op_id));
    assert_eq!(dto["input"]["title"], json!("쇼케이스"));

    let (access, _) = parse_access(Some(&json!({ "publicId": share_id }))).unwrap();
    assert!(matches!(access, ShareAccessKey::PublicId(ref pid) if pid == share_id));
    assert!(parse_access(Some(&json!({ "publicId": "not-a-uuid" }))).is_err());
    assert!(parse_access(Some(&json!({ "publicId": share_id, "token": "a".repeat(43) }))).is_err());
}

#[test]
fn parse_preview_cursor_rejects_empty_ordinal_without_panicking() {
    let digest = "a".repeat(64);
    assert_eq!(parse_preview_cursor(&format!(".{digest}")), None);
    assert_eq!(parse_preview_cursor(".abc"), None);
    assert_eq!(parse_preview_cursor("1."), None);
    assert_eq!(parse_preview_cursor(&format!("01.{digest}")), None);
    assert_eq!(parse_preview_cursor(&format!("1000001.{digest}")), None);
    assert_eq!(
        parse_preview_cursor(&format!("0.{digest}")),
        Some((0, digest.as_str()))
    );
    assert_eq!(
        parse_preview_cursor(&format!("12.{digest}")),
        Some((12, digest.as_str()))
    );
}

#[test]
fn completed_preview_capture_allows_historical_read_and_checks_binding() {
    let pin = CaptureSubjectPin {
        schema_version: 1,
        work_id: "w1".into(),
        project_id: "p1".into(),
        artifact_id: "a1".into(),
        review_id: "rv1".into(),
        revision_id: "rev1".into(),
        root_graph_hash: "a".repeat(64),
    };
    let mut other = pin.clone();
    other.revision_id = "rev2".into();
    // Completed capture remains readable regardless of review decision status (including cancelled).
    assert!(classify_completed_preview_capture(true, &pin, &pin).is_none());
    assert!(matches!(
        classify_completed_preview_capture(false, &pin, &pin),
        Some(ReviewPreviewBatchOutcome::VersionMismatch)
    ));
    assert!(matches!(
        classify_completed_preview_capture(true, &other, &pin),
        Some(ReviewPreviewBatchOutcome::VersionMismatch)
    ));
}
