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
