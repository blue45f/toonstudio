#![forbid(unsafe_code)]
//! 창작 스튜디오 PG17 fail-closed, RBAC 선행 검증, `//` 슬래시 병합 및 금지 필드 비노출 회귀 테스트.

use std::net::TcpListener;
use std::sync::Arc;

use bytes::Bytes;
use serde_json::json;

use super::pg17_shared::{collapsed_segments, sanitize_creator_json, CACHE_PRIVATE_NO_STORE};
use super::tests::{ctx_anon, ctx_cookie, seed_work, test_state};
use super::{collab_ops, handle_pg17_creator, matches_path, pg17_ext};
use crate::config::{CoreRuntimeMode, ServerConfig};
use crate::http_types::{parse_request_target, HttpMethod, HttpRequest};
use crate::pg_read::PgReadSettings;
use crate::pg_rw::PgRwPool;
use crate::pg_tls::PgConnectionMode;
use crate::routes::CoreState;
use crate::security_middleware::{session_cookie_name, ApiError};
use crate::storage::InMemoryStorage;

fn raw_req(method: HttpMethod, target: &str, headers: Vec<(&str, &str)>, body: &[u8]) -> HttpRequest {
    let (path, normalized_lower_path, raw_query, query) = parse_request_target(target);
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
        body: Bytes::copy_from_slice(body),
    }
}

fn assert_private_no_store_err(err: &ApiError) {
    assert!(
        err.headers.iter().any(|(k, v)| {
            k.eq_ignore_ascii_case("cache-control") && v == CACHE_PRIVATE_NO_STORE
        }),
        "expected private no-store header on error status {}, got {:?}",
        err.status,
        err.headers
    );
}

fn unreachable_pool_with_secret() -> PgRwPool {
    let listener = TcpListener::bind("127.0.0.1:0").expect("bind loopback");
    let port = listener.local_addr().expect("local addr").port();
    drop(listener);
    let dsn = format!("{}://creator_u:S3cr3tCreatorPw@127.0.0.1:{port}/toonstudio?sslmode=disable", "postgres");
    PgRwPool::from_settings(&PgReadSettings {
        dsn,
        max_size: 1,
        connection_mode: PgConnectionMode::Direct,
        extra_ca_paths: vec![],
        cert_sha256_pin: None,
    })
    .expect("build unreachable pool")
}

#[test]
fn matches_path_collapses_slashes_and_ignores_keyword_case() {
    for target in [
        "/API//creator//works/WorkAbC//production",
        "/api//CREATOR/studio//personal-kit/",
        "/api//creator//review/AbCdEf0123456789AbCdEf0123456789//feedback",
        "/api//creator//works/w1//team//comments/t1//reanchor",
        "/api//creator//works/w1//team//document//offline-owner-receipt",
        "/api//creator//works/w1//screen-share//ice",
        "/api//creator//works/w1//voice//ice",
        "/api//creator//works/w1//production-tasks/task-1//review-completion",
    ] {
        assert!(matches_path(target), "must match {target}");
    }
    assert!(!matches_path("/api//creator//trash"));
    assert!(!matches_path("/api//creator//works/w1//team"));
    assert_eq!(
        collapsed_segments("/API//creator//works/WorkAbC//production"),
        vec!["API", "creator", "works", "WorkAbC", "production"]
    );
}

#[test]
fn pg17_handlers_fail_closed_503_without_in_memory_fallback_and_hide_db_secrets() {
    let state = test_state();
    // 인메모리 원장에 작품을 심어도 PG17 경로는 절대 읽지 않아야 한다.
    seed_work(&state, "work-mem", "owner-1");

    let cases_creator = [
        (HttpMethod::Get, "/api/creator/works"),
        (HttpMethod::Post, "/api//creator//works"),
        (HttpMethod::Get, "/api/creator/works/work-mem"),
        (HttpMethod::Get, "/api/creator/series"),
        (HttpMethod::Get, "/api/creator/challenges"),
        (HttpMethod::Get, "/api/creator/users/owner-1/profile"),
    ];
    for (method, target) in cases_creator {
        match handle_pg17_creator(&state, &raw_req(method, target, vec![], b""), &ctx_cookie("owner-1")) {
            Err(err) => {
                assert_eq!(err.status, 503, "expected 503 for {target}");
                assert_private_no_store_err(&err);
            }
            Ok(_) => panic!("expected fail-closed 503 for {target}"),
        }
    }

    let cases_ext = [
        (HttpMethod::Get, "/api//creator//works/work-mem//production"),
        (HttpMethod::Get, "/api/creator/studio/personal-kit"),
        (HttpMethod::Get, "/api/creator/works/work-mem/review-links"),
        (HttpMethod::Get, "/api/creator/works/work-mem/team/comments"),
        (HttpMethod::Get, "/api/creator/role-workspaces/global"),
        (HttpMethod::Get, "/api/creator/works/work-mem/scoped-write"),
        (HttpMethod::Get, "/api/creator/review/AbCdEf0123456789AbCdEf0123456789"),
        (HttpMethod::Get, "/api/creator/role-directory"),
    ];
    for (method, target) in cases_ext {
        match pg17_ext::handle(&state, &raw_req(method, target, vec![], b""), &ctx_cookie("owner-1")) {
            Err(err) => {
                assert_eq!(err.status, 503, "expected 503 for {target}");
                assert_private_no_store_err(&err);
            }
            Ok(_) => panic!("expected fail-closed 503 for {target}"),
        }
    }

    let cfg = ServerConfig::from_env_map(|_| None).expect("default config");
    let pool = Arc::new(unreachable_pool_with_secret());
    let mut pg_state = CoreState::with_storage(cfg, Arc::new(InMemoryStorage::new()), "pg17-direct");
    pg_state.config.runtime_mode = CoreRuntimeMode::RustPg17Runtime;
    pg_state.pg_rw = Some(pool);
    seed_work(&pg_state, "work-mem", "owner-1");

    match handle_pg17_creator(
        &pg_state,
        &raw_req(HttpMethod::Get, "/api//creator//works/work-mem", vec![], b""),
        &ctx_cookie("owner-1"),
    ) {
        Err(err) => {
            assert_eq!(err.status, 503);
            assert_private_no_store_err(&err);
            assert!(!err.body.to_string().contains("S3cr3tCreatorPw"));
        }
        Ok(_) => panic!("expected fail-closed 503 on unreachable PG"),
    }

    // ICE 정책도 PG17 활성 시 인메모리 작품을 무시하고 503으로 fail-closed 해야 한다.
    let no_pool_cfg = ServerConfig::from_env_map(|_| None).expect("default config");
    let mut no_pool_state =
        CoreState::with_storage(no_pool_cfg, Arc::new(InMemoryStorage::new()), "pg17-direct");
    no_pool_state.config.runtime_mode = CoreRuntimeMode::RustPg17Runtime;
    seed_work(&no_pool_state, "work-mem", "owner-1");
    match collab_ops::issue_ice_policy(&no_pool_state, "work-mem", "voice", &ctx_cookie("owner-1")) {
        Err(err) => {
            assert_eq!(err.status, 503);
            assert_private_no_store_err(&err);
        }
        Ok(_) => panic!("expected fail-closed 503 for ICE without pg_rw pool"),
    }

    // auth-ticket 실패 응답도 private, no-store를 강제한다.
    match collab_ops::issue_studio_live_auth_ticket(
        &no_pool_state,
        &raw_req(HttpMethod::Post, "/api/creator/studio-live/auth-ticket", vec![], b"{"),
        &ctx_anon(),
    ) {
        Err(err) => {
            assert_eq!(err.status, 401);
            assert_private_no_store_err(&err);
        }
        Ok(_) => panic!("expected 401 before body parse"),
    }

    // offline-owner-receipt는 쿠키 없으면 401 + private, no-store 반환.
    let _cookie_hdr = format!("{}=tok", session_cookie_name(&no_pool_state.config));
    match collab_ops::issue_offline_owner_receipt(
        &no_pool_state,
        "work-mem",
        &raw_req(
            HttpMethod::Get,
            "/api/creator/works/work-mem/team/document/offline-owner-receipt",
            vec![],
            b"",
        ),
        &ctx_cookie("owner-1"),
    ) {
        Err(err) => {
            assert_eq!(err.status, 401);
            assert_private_no_store_err(&err);
        }
        Ok(_) => panic!("expected 401 without session cookie"),
    }
}

#[test]
fn auth_runs_before_body_parsing_and_sanitizer_strips_forbidden_fields() {
    let cfg = ServerConfig::from_env_map(|_| None).expect("default config");
    let pool = Arc::new(unreachable_pool_with_secret());
    let mut state = CoreState::with_storage(cfg, Arc::new(InMemoryStorage::new()), "pg17-direct");
    state.config.runtime_mode = CoreRuntimeMode::RustPg17Runtime;
    state.pg_rw = Some(pool);

    for target in [
        "/api/creator/works",
        "/api/creator/series",
        "/api/creator/works/w1/external-publications",
        "/api/creator/works/w1/comments",
    ] {
        match handle_pg17_creator(&state, &raw_req(HttpMethod::Post, target, vec![], b"{bad-json"), &ctx_anon()) {
            Err(err) => {
                assert_eq!(err.status, 401, "expected 401 before body parse on {target}");
                assert_private_no_store_err(&err);
            }
            Ok(_) => panic!("expected 401 for anon on {target}"),
        }
    }

    for (method, target) in [
        (HttpMethod::Put, "/api/creator/works/w1/production"),
        (HttpMethod::Put, "/api/creator/studio/personal-kit"),
        (HttpMethod::Post, "/api/creator/works/w1/review-links"),
        (HttpMethod::Post, "/api/creator/works/w1/team/comments"),
        (HttpMethod::Post, "/api/creator/role-profiles/batch"),
        (HttpMethod::Post, "/api/creator/works/w1/scoped-write"),
        (HttpMethod::Get, "/api/creator/works/w1/production-tasks/%EC%84%A0%ED%99%94%20%EC%88%98%EC%A0%95%201/review-completion"),
        (HttpMethod::Post, "/api/creator/works/w1/production-tasks/%EC%84%A0%ED%99%94%20%EC%88%98%EC%A0%95%201/review-completion"),
    ] {
        match pg17_ext::handle(&state, &raw_req(method, target, vec![], b"{bad-json"), &ctx_anon()) {
            Err(err) => {
                assert_eq!(err.status, 403, "expected 403 before body parse on {target}");
                assert_private_no_store_err(&err);
            }
            Ok(_) => panic!("expected 403 for anon on {target}"),
        }
    }

    // 잘못된 workId·추가 필드(completedBy)는 PG17 연결 전에 400 + private, no-store로 거부된다.
    for (method, target, body) in [
        (
            HttpMethod::Get,
            "/api/creator/works/bad!work/production-tasks/task-1/review-completion",
            b"".as_slice(),
        ),
        (
            HttpMethod::Post,
            "/api/creator/works/w1/production-tasks/task-1/review-completion",
            br#"{"requestId":"r1","baseRevision":1,"proofDigest":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","confirmedCriteria":["A"],"completedBy":"spoof"}"#.as_slice(),
        ),
    ] {
        match pg17_ext::handle(&state, &raw_req(method, target, vec![], body), &ctx_cookie("owner-1")) {
            Err(err) => {
                assert_eq!(err.status, 400, "expected 400 for {target}");
                assert_eq!(err.body["code"], json!("studio_review_task_completion_criteria"));
                assert_private_no_store_err(&err);
            }
            Ok(_) => panic!("expected 400 for {target}"),
        }
    }

    // 유효한 입력은 DB 미도달 시 503으로 fail-closed 한다(오류 본문에 비밀번호 비노출).
    match pg17_ext::handle(
        &state,
        &raw_req(
            HttpMethod::Post,
            "/api/creator/works/w1/production-tasks/%EC%84%A0%ED%99%94%20%EC%88%98%EC%A0%95%201/review-completion",
            vec![],
            br#"{"requestId":"r1","baseRevision":1,"proofDigest":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","confirmedCriteria":["A"]}"#,
        ),
        &ctx_cookie("owner-1"),
    ) {
        Err(err) => {
            assert_eq!(err.status, 503);
            assert_private_no_store_err(&err);
            assert!(!err.body.to_string().contains("S3cr3tCreatorPw"));
        }
        Ok(_) => panic!("expected fail-closed 503 for valid review-completion request"),
    }

    let mut payload = json!({
        "displayName": "작가",
        "hasPayoutHandle": true,
        "payoutHandle": "secret-bank-123",
        "objectPath": "private/r2/key.bin",
        "deleteToken": "del-tok",
        "tokenHash": "abc123",
        "passwordHash": "argon2id$...",
        "invitationId": "inv-secret",
        "providerId": "cloudflare-r2",
        "inviteToken": "tok-invite",
        "recipientBindingHash": "bind-hash",
        "ciphertext": "enc-blob",
        "reviewToken": "one-time-tok",
        "nested": [{
            "tokenHash": "nested-hash",
            "payoutHandle": "nested-bank",
            "providerId": "nested-provider",
            "inviteToken": "nested-invite",
            "recipientBindingHash": "nested-bind",
            "ciphertext": "nested-cipher",
            "ok": 1
        }]
    });
    let mut create_resp = payload.clone();
    sanitize_creator_json(&mut create_resp, true);
    assert_eq!(create_resp["hasPayoutHandle"], json!(true));
    assert_eq!(create_resp["reviewToken"], json!("one-time-tok"));
    for forbidden in [
        "payoutHandle",
        "objectPath",
        "deleteToken",
        "tokenHash",
        "passwordHash",
        "invitationId",
        "providerId",
        "inviteToken",
        "recipientBindingHash",
        "ciphertext",
    ] {
        assert!(create_resp.get(forbidden).is_none(), "leaked {forbidden}");
        assert!(create_resp["nested"][0].get(forbidden).is_none());
    }

    sanitize_creator_json(&mut payload, false);
    assert!(payload.get("reviewToken").is_none(), "reviewToken must be stripped outside create");

    let ice_bad = collab_ops::build_ice_policy_with_env(
        "u1",
        "w1",
        "voice",
        1_785_000_000_000,
        |k| match k {
            "STUDIO_VOICE_TURN_URLS" => Some("turn:turn.cloudflare.com:3478".into()),
            "STUDIO_VOICE_TURN_SHARED_SECRET" => Some("short".into()),
            "STUDIO_VOICE_TURN_MONTHLY_USED_GB" => Some("1".into()),
            _ => None,
        },
    );
    assert_eq!(ice_bad["mode"], json!("stun"));
    assert_eq!(
        ice_bad["turnQuotaGuard"]["reason"],
        json!("turn-downgraded-invalid-config")
    );
}

#[test]
fn validate_production_document_rejects_mismatched_version_review_ref_work_id() {
    let mut doc = super::production::empty_production_doc("work-1", "작품", "2026-12-20T00:00:00.000Z");
    doc["versions"] = json!([{
        "id": "v1",
        "tasks": [{
            "id": "t1",
            "reviewRef": {
                "subject": {
                    "schemaVersion": 1, "workId": "other-work", "projectId": "p1",
                    "artifactId": "a1", "reviewId": "r1", "revisionId": "rev1",
                    "rootGraphHash": "a".repeat(64)
                },
                "commentId": "c1",
                "handoffId": null
            }
        }]
    }]);
    let err = super::production::validate_production_document("work-1", &doc)
        .expect_err("version reviewRef mismatch must fail");
    assert_eq!(err.status, 400);
    assert_eq!(err.body["code"], json!("studio_production_review_reference_invalid"));
}

#[test]
fn patch_work_validates_field_mask_auth_and_maps_scoped_and_conflict_errors() {
    use crate::pg_rw::creator::scoped_write_effects::ScopedWriteDeniedCode;
    use crate::pg_rw::creator::works_role_pipeline_guard::DRAFT_COLLAB_STATUS_LOCKED_CODE;
    use crate::pg_rw::PgRwError;

    // 1) 비인증 PATCH /api/creator/works/:id는 본문 파싱 전에 401 + private, no-store.
    let cfg = ServerConfig::from_env_map(|_| None).expect("default config");
    let pool = Arc::new(unreachable_pool_with_secret());
    let mut state = CoreState::with_storage(cfg, Arc::new(InMemoryStorage::new()), "pg17-direct");
    state.config.runtime_mode = CoreRuntimeMode::RustPg17Runtime;
    state.pg_rw = Some(pool);
    let err = match handle_pg17_creator(
        &state,
        &raw_req(HttpMethod::Patch, "/api/creator/works/w1", vec![], b"{bad-json"),
        &ctx_anon(),
    ) {
        Err(e) => e,
        Ok(_) => panic!("anon PATCH must fail"),
    };
    assert_eq!(err.status, 401);
    assert_private_no_store_err(&err);

    // 2) 메타데이터 전용 PATCH는 doc/pages/status/series/challenge가 None이어야 한다.
    let (rev, patch) = super::pg17_works::parse_update_work_patch_body(&json!({
        "title": "새 제목",
        "baseRevision": 3
    }))
    .expect("metadata patch ok");
    assert_eq!(rev, Some(3));
    assert_eq!(patch.title.as_deref(), Some("새 제목"));
    assert!(patch.doc.is_none() && patch.pages.is_none() && patch.status.is_none() && patch.series_id.is_none() && patch.challenge_id.is_none());

    // 3) doc PATCH는 doc.is_some() + readerCapabilities 허용 + seriesId: null 명시 해제 + 길이 160 허용.
    let id_160 = "a".repeat(160);
    let (rev_doc, patch_doc) = super::pg17_works::parse_update_work_patch_body(&json!({
        "doc": { "pagesList": [] },
        "seriesId": null,
        "challengeId": id_160,
        "readerCapabilities": ["layer-composite-folder.v1"]
    }))
    .expect("doc patch ok");
    assert_eq!(rev_doc, None);
    assert!(patch_doc.doc.is_some() && patch_doc.pages.is_none() && patch_doc.status.is_none());
    assert_eq!(patch_doc.series_id, Some(None));
    assert_eq!(patch_doc.challenge_id.as_ref().and_then(Option::as_deref), Some(id_160.as_str()));
    assert_eq!(patch_doc.reader_capabilities, vec!["layer-composite-folder.v1".to_string()]);

    // 4) 금지 필드(remixFromId, expectedRevision, userId, hidden), 빈 패치, 범위 위반, ref ID 161자는 400.
    let id_161 = "a".repeat(161);
    for bad in [
        json!({}),
        json!({ "baseRevision": 2 }),
        json!({ "remixFromId": "src-1" }),
        json!({ "title": "제목", "expectedRevision": 2 }),
        json!({ "userId": "spoof" }),
        json!({ "hidden": false }),
        json!({ "title": "   " }),
        json!({ "baseRevision": 0, "title": "제목" }),
        json!({ "status": "archived" }),
        json!({ "doc": [] }),
        json!({ "tags": ["1", "2", "3", "4", "5", "6", "7", "8", "9"] }),
        json!({ "seriesId": id_161 }),
        json!({ "titleId": id_161 }),
        json!({ "challengeId": id_161 }),
        json!({ "title": "제목", "readerCapabilities": [123] }),
    ] {
        let e = super::pg17_works::parse_update_work_patch_body(&bad)
            .expect_err("forbidden or invalid patch must return 400");
        assert_eq!(e.status, 400, "body={bad}");
    }

    // 4b) patch_team_doc expectedRevision/baseRevision 파서는 비정수/0/음수/문자열을 400으로 거부.
    assert_eq!(super::pg17_social_team::parse_optional_expected_revision(&json!({})).unwrap(), None);
    assert_eq!(super::pg17_social_team::parse_optional_expected_revision(&json!({ "expectedRevision": 4 })).unwrap(), Some(4));
    assert_eq!(super::pg17_social_team::parse_optional_expected_revision(&json!({ "baseRevision": 7 })).unwrap(), Some(7));
    for bad in [
        json!({ "expectedRevision": "4" }),
        json!({ "expectedRevision": 0 }),
        json!({ "expectedRevision": -1 }),
        json!({ "expectedRevision": 1.5 }),
        json!({ "expectedRevision": null }),
        json!({ "baseRevision": "bad" }),
        json!({ "baseRevision": 0 }),
        json!({ "expectedRevision": "bad", "baseRevision": 2 }),
        json!({ "expectedRevision": 3, "baseRevision": 2 }),
    ] {
        let e = super::pg17_social_team::parse_optional_expected_revision(&bad)
            .expect_err("invalid expectedRevision/baseRevision must return 400");
        assert_eq!(e.status, 400, "body={bad}");
    }
    assert_eq!(super::pg17_social_team::parse_optional_expected_revision(&json!({ "expectedRevision": 3, "baseRevision": 3 })).unwrap(), Some(3));

    // 5) rolePipeline 제한 편집 거부 5종은 403 + studio_scoped_* 코드 유지.
    for code in [
        ScopedWriteDeniedCode::Scope,
        ScopedWriteDeniedCode::Context,
        ScopedWriteDeniedCode::Policy,
        ScopedWriteDeniedCode::Ambiguous,
        ScopedWriteDeniedCode::Unresolved,
    ] {
        let api_err = super::pg17_shared::map_pg_rw_err(code.into_pg_error());
        assert_eq!(api_err.status, 403);
        assert_eq!(api_err.body["code"], json!(code.full_code()));
        assert_eq!(api_err.body["message"], json!(code.message()));
    }

    // 6) 임시 공동 작업실 상태 잠금 및 revision 충돌은 409 + 정본 코드/currentRevision 유지.
    let draft_err = super::pg17_shared::map_pg_rw_err(PgRwError::Conflict {
        code: Some(DRAFT_COLLAB_STATUS_LOCKED_CODE.to_string()),
        message: DRAFT_COLLAB_STATUS_LOCKED_CODE.to_string(),
        details: None,
    });
    assert_eq!(draft_err.status, 409);
    assert_eq!(draft_err.body["code"], json!(DRAFT_COLLAB_STATUS_LOCKED_CODE));

    let rev_err = super::pg17_shared::map_pg_rw_err(PgRwError::Conflict {
        code: Some("creator_work_revision_conflict".to_string()),
        message: "conflict".to_string(),
        details: Some(json!({ "currentRevision": 9 })),
    });
    assert_eq!(rev_err.status, 409);
    assert_eq!(rev_err.body["code"], json!("creator_work_revision_conflict"));
    assert_eq!(rev_err.body["currentRevision"], json!(9));
}
