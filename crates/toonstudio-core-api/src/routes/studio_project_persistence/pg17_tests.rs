#![forbid(unsafe_code)]

use std::net::TcpListener;
use std::sync::{Arc, Mutex};

use bytes::Bytes;
use serde_json::json;

use super::*;
use crate::aes_gcm::VerifiedSession;
use crate::config::ServerConfig;
use crate::crypto::unix_timestamp_ms;
use crate::http_types::{parse_request_target, HttpMethod, HttpRequest};
use crate::pg_read::PgReadSettings;
use crate::pg_rw::{studio_project_persistence as pg_spp, PgRwError, PgRwPool};
use crate::pg_tls::PgConnectionMode;
use crate::security_middleware::{ApiError, AuthSource, RequestContext};
use crate::storage::InMemoryStorage;

const PRIVATE_NO_STORE: &str = "private, no-store, max-age=0";

fn test_state() -> CoreState {
    CoreState::with_storage(
        ServerConfig::from_env_map(|_| None).expect("default config"),
        Arc::new(InMemoryStorage::new()),
        "in-memory",
    )
}

fn ctx_for(uid: Option<&str>) -> RequestContext {
    RequestContext {
        request_id: "req_spp_pg17_test".into(),
        auth_user: uid.map(|u| VerifiedSession {
            user_id: u.to_string(),
            session_version: 1,
            expires_at_ms: unix_timestamp_ms() + 3_600_000,
        }),
        auth_source: uid.map(|_| AuthSource::Cookie),
    }
}

fn build_req(method: HttpMethod, target: &str, body: &[u8]) -> HttpRequest {
    let (path, normalized_lower_path, raw_query, query) = parse_request_target(target);
    HttpRequest {
        method,
        raw_target: target.into(),
        path,
        normalized_lower_path,
        raw_query,
        query,
        headers: vec![],
        body: Bytes::copy_from_slice(body),
    }
}

fn closed_port_pool() -> PgRwPool {
    let listener = TcpListener::bind("127.0.0.1:0").expect("bind port");
    let port = listener.local_addr().expect("local addr").port();
    drop(listener);
    PgRwPool::from_settings(&PgReadSettings {
        dsn: format!("{}://spp:topS3cr3tPw@127.0.0.1:{port}/toonstudio?sslmode=disable", "postgres"),
        max_size: 1,
        connection_mode: PgConnectionMode::Direct,
        extra_ca_paths: vec![],
        cert_sha256_pin: None,
    })
    .expect("build closed-port pool")
}

fn expect_api_err(res: Result<HttpResponse, ApiError>) -> ApiError {
    match res {
        Err(err) => err,
        Ok(ok) => panic!("expected ApiError, got HTTP {}", ok.status),
    }
}

fn expect_opt_api_err(res: Result<Option<HttpResponse>, ApiError>) -> ApiError {
    match res {
        Err(err) => err,
        Ok(Some(ok)) => panic!("expected ApiError, got Some(HTTP {})", ok.status),
        Ok(None) => panic!("expected ApiError, got None"),
    }
}

fn has_private_no_store_err(err: &ApiError) -> bool {
    err.headers
        .iter()
        .any(|(k, v)| k.eq_ignore_ascii_case("cache-control") && v == PRIVATE_NO_STORE)
}

fn assert_unavailable_503(err: &ApiError) {
    assert_eq!(err.status, 503);
    assert_eq!(err.body["code"], json!("DATABASE_UNAVAILABLE"));
    assert_eq!(err.body["capability"], json!(PG17_DOMAIN));
    assert!(has_private_no_store_err(err));
    let serialized = err.body.to_string();
    for (idx, secret) in ["topS3cr3tPw", "postgres://", "SQLSTATE", "42P01", "spp"].iter().enumerate() {
        assert!(!serialized.contains(secret), "leaked forbidden token #{idx}");
    }
}

#[test]
fn matches_path_and_parse_route_collapse_double_slashes_and_preserve_id_case() {
    for target in [
        "//API//studio//shared-projects//",
        "//API//studio//projects//ProjA//SCENE-CARDS//",
        "/api/studio/projects/ProjA//story-structure-map",
        "/api/studio/projects/ProjA//members//UserB",
        "/api/studio/projects/ProjA//members//RESPOND",
    ] {
        let req = build_req(HttpMethod::Get, target, b"");
        assert!(matches_path(&req.path), "must match {target}");
    }
    for rejected in [
        "/api/studio/projects",
        "/api/studio/projects//scene-cards",
        "/api/studio/projects/ProjA/unknown",
        "/api/studio/space/access",
    ] {
        let req = build_req(HttpMethod::Get, rejected, b"");
        assert!(!matches_path(&req.path), "must reject {rejected}");
    }

    let doc_req = build_req(
        HttpMethod::Get,
        "//API//studio//projects//ProjA//SCENE-CARDS//",
        b"",
    );
    assert_eq!(
        parse_route(&doc_req),
        Some(RouteAction::GetDocument {
            project_id: "ProjA",
            kind: DocumentKind::SceneCards,
        })
    );
    let member_req = build_req(
        HttpMethod::Put,
        "/api/studio/projects/ProjA//members//UserB//",
        b"",
    );
    assert_eq!(
        parse_route(&member_req),
        Some(RouteAction::SaveMember {
            project_id: "ProjA",
            member_id: "UserB",
        })
    );
    let respond_req = build_req(
        HttpMethod::Post,
        "/api/studio/projects/ProjA//members//RESPOND",
        b"",
    );
    assert_eq!(
        parse_route(&respond_req),
        Some(RouteAction::RespondMemberInvite {
            project_id: "ProjA"
        })
    );
    let shared_req = build_req(HttpMethod::Head, "//api//studio//shared-projects//", b"");
    assert_eq!(parse_route(&shared_req), Some(RouteAction::SharedProjects));
}

#[test]
fn pg17_dispatch_fails_closed_with_503_for_all_routes_when_pool_missing() {
    let cases = [
        (HttpMethod::Get, "/api/studio/shared-projects"),
        (HttpMethod::Head, "/api/studio/shared-projects"),
        (HttpMethod::Get, "/api/studio/projects/p1/access"),
        (HttpMethod::Get, "/api/studio/projects/p1/members"),
        (HttpMethod::Put, "/api/studio/projects/p1/members/u2"),
        (HttpMethod::Delete, "/api/studio/projects/p1/members/u2"),
        (HttpMethod::Post, "/api/studio/projects/p1/members/respond"),
        (HttpMethod::Get, "/api/studio/projects/p1/story-structure-map"),
        (HttpMethod::Put, "/api/studio/projects/p1/story-structure-map"),
        (HttpMethod::Get, "/api/studio/projects/p1/scene-cards"),
        (HttpMethod::Put, "/api/studio/projects/p1/scene-cards"),
        (HttpMethod::Get, "/api/studio/projects/p1/story-stage-pipeline"),
        (HttpMethod::Put, "/api/studio/projects/p1/story-stage-pipeline"),
        (HttpMethod::Get, "/api/studio/projects/p1/candidate-decisions"),
        (HttpMethod::Put, "/api/studio/projects/p1/candidate-decisions"),
        (HttpMethod::Get, "/api/studio/projects/p1/identity-anchor-bible"),
        (HttpMethod::Put, "/api/studio/projects/p1/identity-anchor-bible"),
    ];
    let owner = ctx_for(Some("owner-1"));
    for (method, target) in cases {
        let req = build_req(method, target, b"{not-json");
        let action = parse_route(&req).expect("route must parse");
        let err = expect_api_err(pg17::dispatch(None, &req, &owner, action));
        assert_unavailable_503(&err);
    }

    if crate::pg_rw::is_pg17_direct_ready(PG17_DOMAIN) {
        let mut cfg = ServerConfig::from_env_map(|_| None).expect("default config");
        cfg.rust_pg17_domains.insert(PG17_DOMAIN.into());
        let state = CoreState::with_storage(cfg, Arc::new(InMemoryStorage::new()), "in-memory");
        let ledger = Mutex::new(StudioProjectPersistenceLedger::default());
        let req = build_req(HttpMethod::Get, "/api/studio/projects/p1/scene-cards", b"");
        let err = expect_opt_api_err(handle(&state, &ledger, &req, &owner));
        assert_unavailable_503(&err);
        assert!(ledger.lock().expect("ledger").documents.is_empty());
    }
}

#[test]
fn pg17_dispatch_checks_auth_id_and_membership_before_body_parsing_and_fails_closed() {
    let pool = closed_port_pool();
    let anon = ctx_for(None);
    let stranger = ctx_for(Some("stranger-1"));

    for (method, target) in [
        (HttpMethod::Put, "/api/studio/projects/p1/scene-cards"),
        (HttpMethod::Put, "/api/studio/projects/p1/members/u2"),
        (HttpMethod::Post, "/api/studio/projects/p1/members/respond"),
        (HttpMethod::Get, "/api/studio/shared-projects"),
        (HttpMethod::Get, "/api/studio/projects/p1/access"),
    ] {
        let req = build_req(method, target, b"{not-json");
        let action = parse_route(&req).expect("route");
        let err = expect_api_err(pg17::dispatch(Some(&pool), &req, &anon, action));
        assert_eq!(err.status, 401);
        assert!(has_private_no_store_err(&err));
    }

    let bad_pid = build_req(
        HttpMethod::Put,
        "/api/studio/projects/bad%07id/scene-cards",
        b"{not-json",
    );
    let pid_err = expect_api_err(pg17::dispatch(
        Some(&pool),
        &bad_pid,
        &stranger,
        parse_route(&bad_pid).expect("route"),
    ));
    assert_eq!(pid_err.status, 400);
    assert_eq!(pid_err.body["code"], json!("invalid_project_id"));
    assert!(has_private_no_store_err(&pid_err));

    // Malformed document body with valid expectedOwnerId must hit PG access check (503 here),
    // never returning a 400 document schema oracle before membership verification.
    let save_oracle = build_req(
        HttpMethod::Put,
        "/api/studio/projects/p1/scene-cards",
        br#"{"expectedOwnerId":"owner-1","baseRevision":-1,"document":"invalid"}"#,
    );
    let save_err = expect_api_err(pg17::dispatch(
        Some(&pool),
        &save_oracle,
        &stranger,
        parse_route(&save_oracle).expect("route"),
    ));
    assert_unavailable_503(&save_err);

    for (method, target, body) in [
        (HttpMethod::Get, "/api/studio/shared-projects", &b""[..]),
        (HttpMethod::Get, "/api/studio/projects/p1/scene-cards", &b""[..]),
        (HttpMethod::Get, "/api/studio/projects/p1/members", &b""[..]),
        (
            HttpMethod::Put,
            "/api/studio/projects/p1/members/u2",
            &br#"{"role":"editor"}"#[..],
        ),
        (
            HttpMethod::Delete,
            "/api/studio/projects/p1/members/u2",
            &b""[..],
        ),
        (
            HttpMethod::Post,
            "/api/studio/projects/p1/members/respond",
            &br#"{"ownerId":"owner-1","accept":true}"#[..],
        ),
    ] {
        let req = build_req(method, target, body);
        let err = expect_api_err(pg17::dispatch(
            Some(&pool),
            &req,
            &stranger,
            parse_route(&req).expect("route"),
        ));
        assert_unavailable_503(&err);
    }
}

#[test]
fn pg17_error_mapping_and_helpers_preserve_contract_and_redact_secrets() {
    let unauth = pg17::map_pg_rw_err(PgRwError::Unauthorized("로그인 필요".into()));
    assert_eq!(unauth.status, 401);
    assert!(has_private_no_store_err(&unauth));

    let forb = pg17::map_pg_rw_err(PgRwError::Forbidden("권한 없음".into()));
    assert_eq!(forb.status, 403);
    assert_eq!(forb.body["code"], json!("project_document_forbidden"));
    assert!(has_private_no_store_err(&forb));

    for (msg, expected_code) in [
        ("철회할 멤버를 찾지 못했어요.", "project_member_not_found"),
        (
            "응답할 초대를 찾지 못했어요.",
            "project_member_invite_not_found",
        ),
        (
            "초대할 사용자를 찾지 못했어요.",
            "project_member_target_not_found",
        ),
    ] {
        let nf = pg17::map_pg_rw_err(PgRwError::NotFound(msg.into()));
        assert_eq!(nf.status, 404);
        assert_eq!(nf.body["code"], json!(expected_code));
        assert!(has_private_no_store_err(&nf));
    }

    for (msg, expected_code) in [
        ("프로젝트 식별자를 확인해 주세요.", "invalid_project_id"),
        ("사용자 식별자를 확인해 주세요.", "invalid_user_id"),
        ("문서 형식과 크기를 확인해 주세요.", "invalid_project_document"),
        (
            "단계 파이프라인의 작품 식별자가 프로젝트와 달라요.",
            "pipeline_work_mismatch",
        ),
        ("소유자는 멤버로 다시 초대할 수 없어요.", "project_member_owner"),
        ("게스트 만료 시각은 앞으로 정해 주세요.", "project_member_expiry"),
        ("멤버 역할과 만료 시각을 확인해 주세요.", "invalid_project_member"),
    ] {
        let bad = pg17::map_pg_rw_err(PgRwError::BadRequest(msg.into()));
        assert_eq!(bad.status, 400);
        assert_eq!(bad.body["code"], json!(expected_code));
        assert!(has_private_no_store_err(&bad));
    }

    let conflict = pg17::map_pg_rw_err(PgRwError::Conflict {
        code: Some("project_document_revision_conflict".into()),
        message: "충돌".into(),
        details: Some(json!({ "latest": { "revision": 2 } })),
    });
    assert_eq!(conflict.status, 409);
    assert_eq!(
        conflict.body["code"],
        json!("project_document_revision_conflict")
    );
    assert_eq!(conflict.body["latest"]["revision"], json!(2));
    assert!(has_private_no_store_err(&conflict));

    let unavail = pg17::map_pg_rw_err(PgRwError::Unavailable(
        concat!("postgres", "://", "spp:topS3cr3tPw@host/db SQLSTATE 42P01").into(),
    ));
    assert_unavailable_503(&unavail);
    let invalid_cfg = pg17::map_pg_rw_err(PgRwError::InvalidConfig("bad postgres:// dsn".into()));
    assert_unavailable_503(&invalid_cfg);

    for kind in [
        DocumentKind::StoryStructureMap,
        DocumentKind::SceneCards,
        DocumentKind::StoryStagePipeline,
        DocumentKind::CandidateDecisions,
        DocumentKind::IdentityAnchorBible,
    ] {
        let pg_kind = pg17::to_pg_kind(kind);
        assert_eq!(pg_kind.as_str(), kind.as_str());
        assert_eq!(pg_kind.label_ko(), kind.label_ko());
    }

    assert_eq!(
        pg17::peek_expected_owner_id(br#"{"expectedOwnerId":"owner-1","document":123}"#),
        Some("owner-1".into())
    );
    assert_eq!(
        pg17::peek_expected_owner_id(br#"{"expectedOwnerId":"\u006fwner-2","document":{}}"#),
        Some("owner-2".into())
    );
    for bad in [
        br#"{not-json"#.as_slice(),
        br#"{"expectedOwnerId":"  "}"#.as_slice(),
        br#"{"expectedOwnerId":"bad\u0007id"}"#.as_slice(),
        br#"{"expectedOwnerId":"a","expectedOwnerId":"b"}"#.as_slice(),
        br#"{"document":{}}"#.as_slice(),
    ] {
        assert_eq!(pg17::peek_expected_owner_id(bad), None);
    }

    assert_eq!(pg_spp::PROJECT_ID_MAX_CHARS, 160);
    let state = test_state();
    assert!(!state.config.is_pg17_domain_enabled(PG17_DOMAIN));
    let ledger = Mutex::new(StudioProjectPersistenceLedger::default());
    let req = build_req(HttpMethod::Get, "/api/studio/projects/p1/scene-cards", b"");
    let res = handle(&state, &ledger, &req, &ctx_for(Some("owner-1")))
        .expect("ledger mode ok")
        .expect("matched route");
    assert_eq!(res.status, 200);
    assert!(res
        .headers
        .iter()
        .any(|(k, v)| k.eq_ignore_ascii_case("cache-control") && v == PRIVATE_NO_STORE));
}
