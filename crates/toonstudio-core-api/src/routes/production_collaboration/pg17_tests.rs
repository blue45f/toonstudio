#![forbid(unsafe_code)]
//! `production-collaboration` PG17 직접 연동 회귀·보안·fail-closed 단위 테스트.

use std::sync::{Arc, Mutex};

use serde_json::{json, Value};

use super::pg17::{
    collapse_api_production_segs, map_pg_rw_err, parse_rate_limit_tail, require_actor_id,
    PG17_DOMAIN, PRIVATE_NO_STORE,
};
use super::pg17_cover_voice::parse_v2_voice_object_ref;
use super::{handle, matches_path, PresenceRuntime, ProductionCollaborationLedger};
use crate::aes_gcm::VerifiedSession;
use crate::config::ServerConfig;
use crate::http_types::{parse_request_target, HttpMethod, HttpRequest, HttpResponse};
use crate::pg_rw::production_collaboration::commands_adapter::DOMAIN_COMMANDS;
use crate::pg_rw::production_collaboration::projects::external_reviews::extract_external_review_token;
use crate::pg_rw::production_collaboration::stage_gates::canonical_digest_hex as sg_digest;
use crate::pg_rw::production_collaboration::voice_commentary::{
    StoredVoiceObjectRef, VoiceCommentaryRecord, OBJECT_CONTRACT_VERSION,
};
use crate::pg_rw::production_collaboration::worldviews::canonical_digest_hex as wv_digest;
use crate::pg_rw::PgRwError;
use crate::routes::CoreState;
use crate::security_middleware::{ApiError, RequestContext};
use crate::storage::InMemoryStorage;

fn make_state() -> CoreState {
    let mut config = ServerConfig::from_env_map(|_| None).expect("config");
    config.rust_pg17_domains.insert(PG17_DOMAIN.to_string());
    let storage = Arc::new(InMemoryStorage::new());
    CoreState::with_storage(config, storage, "in-memory")
}

fn make_req(method: HttpMethod, target: &str, headers: Vec<(&str, &str)>, body: &[u8]) -> HttpRequest {
    let (path, normalized_lower_path, raw_query, query) = parse_request_target(target);
    HttpRequest {
        method,
        raw_target: target.to_string(),
        path,
        normalized_lower_path,
        raw_query,
        query,
        headers: headers
            .into_iter()
            .map(|(k, v)| (k.to_string(), v.to_string()))
            .collect(),
        body: body.to_vec().into(),
    }
}

fn ctx_for(user_id: Option<&str>) -> RequestContext {
    RequestContext {
        request_id: "test-pg17-prod".to_string(),
        auth_user: user_id.map(|id| VerifiedSession {
            user_id: id.to_string(),
            session_version: 1,
            expires_at_ms: 9_999_999_999_999,
        }),
        auth_source: None,
    }
}

fn assert_private_no_store_err(err: &ApiError) {
    let cc = err
        .headers
        .iter()
        .find(|(k, _)| k.eq_ignore_ascii_case("cache-control"))
        .map(|(_, v)| v.as_str());
    assert_eq!(cc, Some(PRIVATE_NO_STORE));
}

fn assert_api_err(res: Result<Option<HttpResponse>, ApiError>, label: &str) -> ApiError {
    match res {
        Err(err) => err,
        Ok(Some(resp)) => panic!("{label}: expected Err, got HttpResponse({})", resp.status),
        Ok(None) => panic!("{label}: expected Err, got unmatched Ok(None)"),
    }
}

#[test]
fn pg17_missing_pool_fails_closed_503_across_all_route_groups_without_memory_fallback() {
    let state = make_state();
    assert!(state.pg_rw.is_none());
    let ledger = Mutex::new(ProductionCollaborationLedger::default());
    let presence = PresenceRuntime::default();
    let user = ctx_for(Some("u-alice"));

    let cases: &[(HttpMethod, &str)] = &[
        (HttpMethod::Get, "/api/production/organizations"),
        (HttpMethod::Get, "/api/production/organizations/org-1/worldviews"),
        (HttpMethod::Get, "/api/production/works/work-1/worldviews"),
        (HttpMethod::Get, "/api/production/shared-library"),
        (HttpMethod::Get, "/api/production/workspaces"),
        (HttpMethod::Get, "/api/production/projects/p-1/episodes/e-1/stage-gates"),
        (HttpMethod::Post, "/api/production/projects/p-1/presence/sync"),
        (HttpMethod::Post, "/api/production/episodes/e-1/slices/partition"),
        (HttpMethod::Get, "/api/production/projects/p-1/episodes/e-1/slices"),
        (HttpMethod::Post, "/api/production/projects/p-1/cover/prepare"),
        (HttpMethod::Post, "/api/production/projects/p-1/episodes/e-1/voice-commentaries/query"),
        (HttpMethod::Post, "/api/production/projects/p-1/integrations/push/subscriptions"),
        (HttpMethod::Get, "/api/production/projects/p-1/integrations/capabilities"),
        (HttpMethod::Get, "/api//production//integrations//google//callback?state=x&code=y"),
        (HttpMethod::Get, "/api/production/projects"),
        (HttpMethod::Get, "/api/production/inbox"),
        (HttpMethod::Get, "/api/production/public-reviews/p-1/r-1"),
        (HttpMethod::Post, "/api/production/projects/p-1/commands"),
    ];

    for (method, target) in cases {
        let req = make_req(method.clone(), target, vec![], b"{malformed");
        let err = assert_api_err(super::pg17::handle(&state, &presence, &req, &user), target);
        assert_eq!(err.status, 503, "route {target} must fail-closed with 503");
        assert_private_no_store_err(&err);
    }

    // PG17_DIRECT_READY_DOMAINS 등록 이후에는 handle()도 동일하게 fail-closed 503이어야 한다.
    if crate::pg_rw::is_pg17_direct_ready(PG17_DOMAIN) {
        let req = make_req(HttpMethod::Get, "/api/production/projects", vec![], b"");
        let err = assert_api_err(handle(&state, &ledger, &presence, &req, &user), "handle");
        assert_eq!(err.status, 503);
        assert_private_no_store_err(&err);
    }

    let guard = ledger.lock().expect("ledger lock");
    assert!(guard.projects.is_empty());
    assert!(guard.organizations.is_empty());
    assert!(guard.workspaces.is_empty());
}

#[test]
fn matches_path_and_lock_traversal_guards_enforce_slash_collapse() {
    assert!(matches_path("/api/production/projects"));
    assert!(matches_path("/api//production//projects//p-1"));
    assert!(!matches_path("/api//production//operation-policy"));
    assert!(!matches_path("/api/production/operation-policy/runtime"));
    assert!(!matches_path("/api//production//organizations/org-1/sso/login"));

    assert_eq!(
        collapse_api_production_segs("/api//PRODUCTION//Projects/ProjCase/Commands"),
        vec!["Projects", "ProjCase", "Commands"]
    );

    let state = make_state();
    let presence = PresenceRuntime::default();
    let user = ctx_for(Some("u-alice"));

    for bad_lock in [
        "/api/production/locks/a//b",
        "/api/production/locks/a/../b",
    ] {
        let req = make_req(HttpMethod::Delete, bad_lock, vec![], b"");
        let err = assert_api_err(super::pg17::handle(&state, &presence, &req, &user), bad_lock);
        assert_eq!(err.status, 400, "{bad_lock} must be rejected before DB");
        assert_private_no_store_err(&err);
    }

    // 앞쪽 경로 // 병합은 허용하되 파일 키 자체는 원문 보존한다.
    let ok_prefix = make_req(HttpMethod::Delete, "/api//production//locks/dir/file.clip", vec![], b"");
    let err = assert_api_err(super::pg17::handle(&state, &presence, &ok_prefix, &user), "ok_prefix");
    assert_eq!(err.status, 503);
    assert_private_no_store_err(&err);
}

#[test]
fn auth_and_external_review_token_checks_reject_before_body_parsing() {
    let err = match require_actor_id(&ctx_for(None), "로그인이 필요해요.") {
        Err(e) => e,
        Ok(_) => panic!("expected forbidden"),
    };
    assert_eq!(err.status, 403);
    assert_private_no_store_err(&err);

    let bad_tok = extract_external_review_token(&["Basic not-bearer"], None);
    assert!(bad_tok.is_err());
}

#[test]
fn map_pg_rw_err_handles_429_prefixes_and_redacts_secrets() {
    let (clean, parsed) = parse_rate_limit_tail("한도 초과예요. (worldviews: 10/10)");
    assert_eq!(clean, "한도 초과예요.");
    assert_eq!(parsed, Some(("worldviews".to_string(), 10, 10)));

    let err_429 = map_pg_rw_err(PgRwError::RateLimited("한도 초과예요. (roundsPerGate: 50/50)".into()));
    assert_eq!(err_429.status, 429);
    assert_eq!(err_429.body["code"], json!("usage_limit_reached"));
    assert_eq!(err_429.body["resource"], json!("roundsPerGate"));
    assert_eq!(err_429.body["current"], json!(50));
    assert_eq!(err_429.body["limit"], json!(50));
    assert_private_no_store_err(&err_429);

    let err_429_plain = map_pg_rw_err(PgRwError::RateLimited("이용 한도에 도달했어요.".into()));
    assert_eq!(err_429_plain.status, 429);
    assert_eq!(err_429_plain.body["code"], json!("usage_limit_reached"));
    assert_private_no_store_err(&err_429_plain);

    let err_503 = map_pg_rw_err(PgRwError::Unavailable(
        "postgres://admin:secret@db.internal/app SQLSTATE 42P01".into(),
    ));
    assert_eq!(err_503.status, 503);
    let dumped = err_503.body.to_string();
    assert!(!dumped.contains("postgres://"));
    assert!(!dumped.contains("secret"));
    assert!(!dumped.contains("SQLSTATE"));
    assert_private_no_store_err(&err_503);

    let err_redacted = map_pg_rw_err(PgRwError::BadRequest("bad tokenDigest=abcdef".into()));
    assert_eq!(err_redacted.status, 400);
    assert!(!err_redacted.body.to_string().contains("tokenDigest"));
    assert_private_no_store_err(&err_redacted);

    let err_rights = map_pg_rw_err(PgRwError::BadRequest(
        "rights_bom_approval_blocked: Rights BOM 미통과".into(),
    ));
    assert_eq!(err_rights.status, 400);
    assert_eq!(err_rights.body["code"], json!("rights_bom_approval_blocked"));
    assert_private_no_store_err(&err_rights);
}

#[test]
fn voice_object_ref_requires_v2_and_public_json_omits_internal_fields() {
    let valid_v2 = json!({
        "contractVersion": OBJECT_CONTRACT_VERSION,
        "providerId": "r2-private-prod",
        "purpose": "derived",
        "digest": format!("sha256:{}", "a".repeat(64)),
        "objectPath": "voice/p-1/item.ogg",
        "contentType": "audio/ogg",
        "byteLength": 1024,
    });
    assert!(parse_v2_voice_object_ref(&valid_v2).is_ok());

    let mut bad_ver = valid_v2.clone();
    bad_ver["contractVersion"] = json!("toonspectrum.supabase-object-storage.v1");
    assert!(parse_v2_voice_object_ref(&bad_ver).is_err());

    let mut empty_provider = valid_v2.clone();
    empty_provider["providerId"] = json!("   ");
    assert!(parse_v2_voice_object_ref(&empty_provider).is_err());

    let rec = VoiceCommentaryRecord {
        id: "vc-1".into(),
        project_id: "p-1".into(),
        episode_id: "e-1".into(),
        author_user_id: "u-1".into(),
        track: json!({
            "id": "vc-1",
            "objectPath": "secret/path",
            "providerId": "secret-provider",
            "objectReference": { "objectPath": "secret/path" },
            "requestHash": "hash",
            "operationId": "op-1",
            "deleteOperationId": "del-1",
        }),
        can_delete: true,
        content_type: "audio/ogg".into(),
        byte_length: 1024,
        sha256: "a".repeat(64),
        object: StoredVoiceObjectRef {
            provider_id: "r2-private-prod".into(),
            purpose: "derived".into(),
            digest: format!("sha256:{}", "a".repeat(64)),
            object_path: "voice/p-1/item.ogg".into(),
            content_type: "audio/ogg".into(),
            byte_length: 1024,
        },
        deleted_at: None,
    };
    let pub_json: Value = rec.to_public_json(Some("https://signed.example.test/item"));
    let dumped = pub_json.to_string();
    for (idx, secret) in [
        "objectPath",
        "providerId",
        "objectReference",
        "requestHash",
        "operationId",
        "deleteOperationId",
    ].iter().enumerate() {
        assert!(!dumped.contains(secret), "public JSON leaked forbidden field #{idx}");
    }
}

#[test]
fn canonical_digest_and_domain_command_catalog_match_contract() {
    assert_eq!(DOMAIN_COMMANDS.len(), 42);
    let wv_a = wv_digest(&json!({ "organizationId": "org-1", "worldviewId": "wv-1", "title": "A" }));
    let wv_b = wv_digest(&json!({ "organizationId": "org-2", "worldviewId": "wv-1", "title": "A" }));
    assert_ne!(wv_a, wv_b);

    let sg_a = sg_digest(&json!({ "projectId": "p-1", "episodeId": "e-1", "stageId": "plan", "value": "approve" }));
    let sg_b = sg_digest(&json!({ "projectId": "p-1", "episodeId": "e-1", "stageId": "art", "value": "approve" }));
    assert_ne!(sg_a, sg_b);
}

#[test]
fn work_worldview_read_scope_filters_other_works_and_org_roles() {
    use super::ledger::{OrgWorldviewRecord, OrganizationMemberRecord, WorldviewWorkLinkRecord};
    use super::worldviews_and_library::linked_worldview_rows;
    let mut ledger = ProductionCollaborationLedger::default();
    for (id, org) in [("wv-a", "org-a"), ("wv-b", "org-b"), ("wv-c", "org-a")] {
        ledger.worldviews.insert(id.into(), OrgWorldviewRecord {
            id: id.into(), organization_id: org.into(), title: id.into(), summary: String::new(),
            revision: 0, created_by: "owner".into(), created_at: String::new(), updated_at: String::new(),
        });
    }
    for (id, work, permission) in [
        ("wv-a", "work-target", "read"),
        ("wv-a", "work-other", "approve"),
        ("wv-b", "work-target", "edit"),
        ("wv-c", "work-other", "approve"),
    ] {
        ledger.worldview_links.entry(id.into()).or_default().push(WorldviewWorkLinkRecord {
            worldview_id: id.into(), work_id: work.into(), permission: permission.into(),
            linked_by: "owner".into(), linked_at: String::new(),
        });
    }
    for (org, role) in [("org-a", "member"), ("org-b", "guest")] {
        ledger.org_members.insert(format!("{org}:actor"), OrganizationMemberRecord {
            organization_id: org.into(), user_id: "actor".into(), role: role.into(), joined_at: String::new(),
        });
    }
    let permissions = |owner| linked_worldview_rows(&ledger, "actor", "work-target", owner)
        .into_iter().map(|(wv, _, perm)| (wv.id.as_str(), perm)).collect::<Vec<_>>();
    assert_eq!(permissions(false), vec![("wv-a", "read")]);
    assert_eq!(permissions(true), vec![("wv-a", "read"), ("wv-b", "edit")]);
    assert!(linked_worldview_rows(&ledger, "unrelated", "work-target", false).is_empty());

    let state = make_state();
    let ledger = Mutex::new(ledger);
    let req = make_req(HttpMethod::Get, "/api/production/works/work-target/worldviews", vec![], b"");
    let unauthenticated = assert_api_err(
        super::worldviews_and_library::handle(&state, &ledger, &req, &ctx_for(None), &["works", "work-target", "worldviews"]),
        "WAL work worldview login",
    );
    assert_eq!(unauthenticated.status, 403);
    assert_private_no_store_err(&unauthenticated);
}
