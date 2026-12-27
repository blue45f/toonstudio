#![forbid(unsafe_code)]
//! 외부 연동 플랫폼 PG17 fail-closed, 소문자 RFC UUID, 일일 할당량 429, 공개 manifest 보존 단위 테스트.

use std::net::TcpListener;
use std::sync::{Arc, Mutex};

use serde_json::json;

use super::access_policy::{
    require_operator_credential_access_for_mode, require_project_access_for_mode,
};
use super::runtime_connectors::connector_status;
use super::runtime_schema::{parse_execute_input, parse_runtime_action};
use super::runtime_service::{
    daily_quota_exceeded_429, execute_with_pg17, handle_list_receipts_with_pool,
    receipt_record_to_json, Pg17ExecuteParams,
};
use super::tests::{
    auth_ctx, build_state, env_from_pairs, header_value, make_request, seed_work, ScriptedOutbound,
    MUTATION_1, NOW_MS,
};
use super::{
    handle_with_env, map_pg_rw_error, require_admin_actor_for_mode, require_pg_rw,
    IntegrationPlatformLedger, RuntimeReceiptRecord,
};
use crate::config::CoreRuntimeMode;
use crate::http_types::HttpMethod;
use crate::outbound_http::OutboundHttpClient;
use crate::pg_read::PgReadSettings;
use crate::pg_rw::{integration_platform as pg_ip, PgRwError, PgRwPool};
use crate::pg_tls::PgConnectionMode;
use crate::routes::domain_store::Ledger;
use crate::security_middleware::ApiError;

const NO_STORE: &str = "private, no-store, max-age=0";

fn err_header<'a>(err: &'a ApiError, name: &str) -> Option<&'a str> {
    err.headers
        .iter()
        .find(|(k, _)| k.eq_ignore_ascii_case(name))
        .map(|(_, v)| v.as_str())
}

fn closed_port_pool(secret: &str) -> PgRwPool {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let port = listener.local_addr().unwrap().port();
    drop(listener);
    PgRwPool::from_settings(&PgReadSettings {
        dsn: format!("postgres://ip:{secret}@127.0.0.1:{port}/app?sslmode=disable"),
        max_size: 1,
        connection_mode: PgConnectionMode::Direct,
        extra_ca_paths: vec![],
        cert_sha256_pin: None,
    })
    .unwrap()
}

#[test]
fn strict_lowercase_rfc_uuid_validation_in_execute_and_ledger() {
    for good in [
        "01234567-89ab-1def-8abc-0123456789ab",
        MUTATION_1,
        "01234567-89ab-8def-babc-0123456789ab",
    ] {
        let req = make_request(
            HttpMethod::Post,
            "/api/integrations/runtime-connectors/execute",
            Some(&json!({
                "projectId": "proj-1",
                "mutationId": good,
                "dryRun": true,
                "request": { "providerId": "wikidata", "action": "trends.read", "input": { "query": "Test" } }
            })),
        );
        assert!(parse_execute_input(&req).is_ok(), "expected accept: {good}");
    }

    for bad in [
        "11111111-1111-4111-8111-11111111111A",
        "01234567-89ab-0def-8abc-0123456789ab",
        "01234567-89ab-9def-8abc-0123456789ab",
        "01234567-89ab-4def-7abc-0123456789ab",
        "01234567-89ab-4def-cabc-0123456789ab",
    ] {
        let req = make_request(
            HttpMethod::Post,
            "/api/integrations/runtime-connectors/execute",
            Some(&json!({
                "projectId": "proj-1",
                "mutationId": bad,
                "dryRun": true,
                "request": { "providerId": "wikidata", "action": "trends.read", "input": { "query": "Test" } }
            })),
        );
        assert_eq!(
            parse_execute_input(&req).unwrap_err().status,
            400,
            "expected reject: {bad}"
        );

        let mut ledger = IntegrationPlatformLedger::default();
        let key = IntegrationPlatformLedger::receipt_key("proj-1", "user-1", bad);
        ledger.receipts.insert(
            key,
            RuntimeReceiptRecord {
                project_id: "proj-1".into(),
                actor_user_id: "user-1".into(),
                mutation_id: bad.into(),
                provider: "wikidata".into(),
                operation: "trends.read".into(),
                request_digest: format!("sha256:{}", "a".repeat(64)),
                state: "pending".into(),
                external_id: None,
                error_code: None,
                response: None,
                created_at_ms: NOW_MS,
                updated_at_ms: NOW_MS,
            },
        );
        assert!(!ledger.valid(), "ledger must reject: {bad}");
    }
}

#[test]
fn public_developer_manifest_stays_accessible_in_pg17_mode_without_pool() {
    let outbound: Arc<dyn OutboundHttpClient> = Arc::new(ScriptedOutbound::new(vec![]));
    let mut state = build_state(outbound);
    state.config.runtime_mode = CoreRuntimeMode::RustPg17Runtime;
    state.config.rust_pg17_domains.insert("integration-platform".into());
    assert!(state.pg_rw.is_none());

    let ledger = Mutex::new(IntegrationPlatformLedger::default());
    let env = env_from_pairs(&[]);
    let mut req = make_request(
        HttpMethod::Get,
        "/api/integrations/developer-manifest",
        None,
    );
    let res = handle_with_env(&state, &ledger, &req, &auth_ctx(None), &env, NOW_MS)
        .unwrap()
        .unwrap();
    assert_eq!(res.status, 200);
    assert_eq!(
        header_value(&res, "cache-control"),
        Some("public, max-age=300, s-maxage=300")
    );
    let etag = header_value(&res, "etag").unwrap().to_string();
    req.headers.push(("if-none-match".into(), etag));
    let not_mod = handle_with_env(&state, &ledger, &req, &auth_ctx(None), &env, NOW_MS)
        .unwrap()
        .unwrap();
    assert_eq!(not_mod.status, 304);

    let unauth = handle_with_env(
        &state,
        &ledger,
        &make_request(HttpMethod::Get, "/api/integrations/catalog", None),
        &auth_ctx(None),
        &env,
        NOW_MS,
    )
    .err()
    .expect("expected 401");
    assert_eq!(unauth.status, 401);
    assert_eq!(err_header(&unauth, "cache-control"), Some(NO_STORE));
}

#[test]
fn maps_pg_rw_errors_daily_quota_429_and_redacts_unavailable() {
    let quota = daily_quota_exceeded_429(
        pg_ip::DAILY_QUOTA_EXCEEDED_CODE,
        3,
        "2026-09-26T00:00:00.000Z",
    );
    assert_eq!(quota.status, 429);
    assert_eq!(
        quota.body,
        json!({
            "statusCode": 429,
            "error": "Too Many Requests",
            "code": "integration_runtime_daily_quota_exceeded",
            "message": "오늘 실행 가능한 외부 연동 횟수를 모두 사용했어요.",
            "limit": 3,
            "resetAt": "2026-09-26T00:00:00.000Z",
        })
    );
    assert_eq!(err_header(&quota, "cache-control"), Some(NO_STORE));

    let secret = "integrationSecretPw888";
    let unavail = map_pg_rw_error(PgRwError::Unavailable(format!(
        "postgres://u:{secret}@db:5432/app"
    )));
    assert_eq!(unavail.status, 503);
    assert_eq!(unavail.body["code"], "DATABASE_UNAVAILABLE");
    assert!(!unavail.body.to_string().contains(secret));
    assert_eq!(err_header(&unavail, "cache-control"), Some(NO_STORE));

    let bad_limit = map_pg_rw_error(PgRwError::InvalidConfig(
        "integration_runtime_daily_limit_invalid".into(),
    ));
    assert_eq!(bad_limit.status, 503);
    assert_eq!(
        bad_limit.body["code"],
        "integration_runtime_daily_limit_invalid"
    );
    assert_eq!(err_header(&bad_limit, "cache-control"), Some(NO_STORE));

    let conflict = map_pg_rw_error(PgRwError::Conflict {
        code: Some("integration_uncertain".into()),
        message: "uncertain".into(),
        details: Some(json!({ "state": "uncertain", "externalId": "ext-1" })),
    });
    assert_eq!(conflict.status, 409);
    assert_eq!(conflict.body["code"], "integration_uncertain");
    assert_eq!(conflict.body["externalId"], "ext-1");
    assert_eq!(err_header(&conflict, "cache-control"), Some(NO_STORE));

    let proj = receipt_record_to_json(&pg_ip::IntegrationReceiptRecord {
        project_id: "proj-1".into(),
        actor_user_id: "actor-hidden".into(),
        mutation_id: MUTATION_1.into(),
        provider: "wikidata".into(),
        operation: "trends.read".into(),
        state: "succeeded".into(),
        external_id: Some("Q1".into()),
        error_code: None,
        response: Some(json!({ "ok": true })),
        created_at_iso: "2026-09-25T00:00:00.000Z".into(),
        updated_at_iso: "2026-09-25T00:00:01.000Z".into(),
    });
    assert!(proj.get("actorUserId").is_none());
    assert!(proj.get("requestDigest").is_none());
    assert!(proj.get("secret").is_none());
    assert_eq!(proj["mutationId"], MUTATION_1);
}

#[test]
fn pg17_mode_fails_closed_for_admin_acl_list_and_execute() {
    let outbound = Arc::new(ScriptedOutbound::new(vec![]));
    let outbound_dyn: Arc<dyn OutboundHttpClient> = outbound.clone();
    let mut state = build_state(outbound_dyn);
    seed_work(&state, "proj-1", "user-1", &[]);
    let ledger = Mutex::new(IntegrationPlatformLedger::default());
    let env = env_from_pairs(&[("SLACK_WEBHOOK_URL", "https://hooks.slack.com/services/A/B/C")]);

    let missing_pool = require_pg_rw(&state).unwrap_err();
    assert_eq!(missing_pool.status, 503);
    assert_eq!(missing_pool.body["code"], "DATABASE_UNAVAILABLE");
    assert_eq!(err_header(&missing_pool, "cache-control"), Some(NO_STORE));

    let list_req = make_request(
        HttpMethod::Get,
        "/api/integrations/runtime-connectors/receipts?projectId=proj-1",
        None,
    );
    let unauth_list =
        handle_list_receipts_with_pool(&state, None, &ledger, &list_req, &auth_ctx(None), NOW_MS)
            .err()
            .expect("expected 401");
    assert_eq!(unauth_list.status, 401);
    assert_eq!(err_header(&unauth_list, "cache-control"), Some(NO_STORE));

    let no_pool_list = handle_list_receipts_with_pool(
        &state,
        None,
        &ledger,
        &list_req,
        &auth_ctx(Some("user-1")),
        NOW_MS,
    )
    .err()
    .expect("expected 503");
    assert_eq!(no_pool_list.status, 503);
    assert_eq!(err_header(&no_pool_list, "cache-control"), Some(NO_STORE));

    let secret = "closedPortIpSecret555";
    let pool = closed_port_pool(secret);
    state.pg_rw = Some(Arc::new(pool));
    let pool_ref = state.pg_rw.as_deref().unwrap();

    let admin_err =
        require_admin_actor_for_mode(&state, &auth_ctx(Some("admin-1")), true).unwrap_err();
    assert_eq!(admin_err.status, 503);
    assert!(!admin_err.body.to_string().contains(secret));
    assert_eq!(err_header(&admin_err, "cache-control"), Some(NO_STORE));

    let acl_err =
        require_project_access_for_mode(&state, &ledger, "user-1", "proj-1", false, true)
            .unwrap_err();
    assert_eq!(acl_err.status, 503);
    assert!(!acl_err.body.to_string().contains(secret));
    assert_eq!(err_header(&acl_err, "cache-control"), Some(NO_STORE));

    let slack_action = parse_runtime_action(&json!({
        "providerId": "slack", "action": "message.send", "input": { "text": "Hi" }
    }))
    .unwrap();
    let slack_conn = connector_status("slack", &env).unwrap();
    let staff_err = require_operator_credential_access_for_mode(
        &state,
        &auth_ctx(Some("admin-1")),
        &env,
        "proj-1",
        &slack_action,
        &slack_conn,
        true,
    )
    .unwrap_err();
    assert_eq!(staff_err.status, 503);
    assert!(!staff_err.body.to_string().contains(secret));
    assert_eq!(err_header(&staff_err, "cache-control"), Some(NO_STORE));

    let list_down = handle_list_receipts_with_pool(
        &state,
        Some(pool_ref),
        &ledger,
        &list_req,
        &auth_ctx(Some("user-1")),
        NOW_MS,
    )
    .err()
    .expect("expected 503");
    assert_eq!(list_down.status, 503);
    assert!(!list_down.body.to_string().contains(secret));

    let exec_req = make_request(
        HttpMethod::Post,
        "/api/integrations/runtime-connectors/execute",
        Some(&json!({
            "projectId": "proj-1",
            "mutationId": MUTATION_1,
            "dryRun": false,
            "confirm": true,
            "request": { "providerId": "wikidata", "action": "trends.read", "input": { "query": "Work" } }
        })),
    );
    let input = parse_execute_input(&exec_req).unwrap();
    let digest = format!("sha256:{}", "b".repeat(64));
    let exec_down = execute_with_pg17(
        &state,
        pool_ref,
        &Pg17ExecuteParams {
            actor_user_id: "user-1",
            input: &input,
            request_digest: &digest,
            provider_id: "wikidata",
            action_name: "trends.read",
            daily_limit: 3,
            window_start_ms: NOW_MS,
            env: &env,
            now_ms: NOW_MS,
        },
    )
    .err()
    .expect("expected 503");
    assert_eq!(exec_down.status, 503);
    assert!(!exec_down.body.to_string().contains(secret));
    assert_eq!(err_header(&exec_down, "cache-control"), Some(NO_STORE));
    assert_eq!(outbound.call_count(), 0);
}
