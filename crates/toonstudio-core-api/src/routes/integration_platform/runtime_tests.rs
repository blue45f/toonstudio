#![forbid(unsafe_code)]
//! 외부 런타임 커넥터(11종 공급자·락 해제 실행·멱등성 재재생·Figma 임시 URL 제거·할당량·영수증 조회) 테스트.

use std::sync::atomic::Ordering;
use std::sync::{Arc, Mutex};

use serde_json::json;

use super::runtime_providers::execute_provider;
use super::runtime_schema::{parse_execute_input, parse_runtime_action};
use super::runtime_service::{
    resolve_daily_limit, utc_day_window, DAILY_LIMIT_ENV, DEFAULT_DAILY_LIMIT,
};
use super::tests::{
    auth_ctx, build_state, env_from_pairs, header_value, make_request, ok_json, ok_text,
    response_json, seed_work, ScriptedOutbound, MUTATION_1, MUTATION_2, NOW_MS,
};
use super::{handle_with_env, IntegrationPlatformLedger};
use crate::http_types::HttpMethod;
use crate::outbound_http::{OutboundError, OutboundHttpClient};

#[test]
fn all_eleven_runtime_providers_normalize_and_redact_outputs() {
    let env = env_from_pairs(&[
        ("NOTION_API_TOKEN", "notion-sec"),
        ("LINEAR_API_TOKEN", "linear-sec"),
        ("JIRA_BASE_URL", "https://example.atlassian.net"),
        ("JIRA_EMAIL", "creator@example.com"),
        ("JIRA_API_TOKEN", "jira-sec"),
        ("TRELLO_ACCESS_TOKEN", "trello-sec"),
        (
            "SLACK_WEBHOOK_URL",
            "https://hooks.slack.com/services/A/B/C",
        ),
        (
            "MICROSOFT_TEAMS_WEBHOOK_URL",
            "https://prod.koreacentral.logic.azure.com/w",
        ),
        ("FIGMA_ACCESS_TOKEN", "figma-sec"),
        ("ZOOM_ACCOUNT_ID", "z-acct"),
        ("ZOOM_CLIENT_ID", "z-cid"),
        ("ZOOM_CLIENT_SECRET", "z-csec"),
        ("NAVER_CLIENT_ID", "n-id"),
        ("NAVER_CLIENT_SECRET", "n-sec"),
    ]);

    let notion_out = ScriptedOutbound::new(vec![ok_json(
        200,
        json!({"id":"pg-1","url":"https://www.notion.so/pg-1","last_edited_time":"2026-09-25T00:00:00Z"}),
    )]);
    let notion_res = execute_provider(
        &parse_runtime_action(
            &json!({"providerId":"notion","action":"task.upsert","input":{"dataSourceId":"ds-1","title":"QA"}}),
        )
        .unwrap(),
        &env,
        &notion_out,
    )
    .unwrap();
    assert_eq!(notion_res.external_id.as_deref(), Some("pg-1"));

    let linear_out = ScriptedOutbound::new(vec![ok_json(
        200,
        json!({"data":{"issueCreate":{"success":true,"issue":{"id":"iss-1","identifier":"WEB-1","title":"QA","url":"https://linear.app/i/1","updatedAt":"now"}}}}),
    )]);
    let linear_res = execute_provider(
        &parse_runtime_action(
            &json!({"providerId":"linear","action":"task.upsert","input":{"teamId":"t-1","title":"QA"}}),
        )
        .unwrap(),
        &env,
        &linear_out,
    )
    .unwrap();
    assert_eq!(linear_res.response["identifier"], "WEB-1");

    let jira_out = ScriptedOutbound::new(vec![ok_json(201, json!({"id":"10001","key":"WEB-12"}))]);
    let jira_res = execute_provider(
        &parse_runtime_action(
            &json!({"providerId":"jira","action":"task.upsert","input":{"projectKey":"WEB","title":"QA","description":"Body"}}),
        )
        .unwrap(),
        &env,
        &jira_out,
    )
    .unwrap();
    assert_eq!(
        jira_res.response["url"],
        "https://example.atlassian.net/browse/WEB-12"
    );
    assert!(!jira_res.response.to_string().contains("jira-sec"));

    let trello_out = ScriptedOutbound::new(vec![ok_json(
        200,
        json!({"id":"card-1","name":"QA","url":"https://trello.com/c/card-1"}),
    )]);
    let trello_res = execute_provider(
        &parse_runtime_action(
            &json!({"providerId":"trello","action":"task.upsert","input":{"listId":"list-1","title":"QA"}}),
        )
        .unwrap(),
        &env,
        &trello_out,
    )
    .unwrap();
    assert_eq!(trello_res.external_id.as_deref(), Some("card-1"));

    let slack_out = ScriptedOutbound::new(vec![ok_text(200, "ok")]);
    assert_eq!(
        execute_provider(
            &parse_runtime_action(
                &json!({"providerId":"slack","action":"message.send","input":{"text":"Hi"}}),
            )
            .unwrap(),
            &env,
            &slack_out,
        )
        .unwrap()
        .response["delivered"],
        true
    );

    let teams_out = ScriptedOutbound::new(vec![ok_json(200, json!({"accepted":true}))]);
    assert_eq!(
        execute_provider(
            &parse_runtime_action(
                &json!({"providerId":"microsoft-teams","action":"message.send","input":{"title":"T","text":"Hi","severity":"warning"}}),
            )
            .unwrap(),
            &env,
            &teams_out,
        )
        .unwrap()
        .response["delivered"],
        true
    );

    let figma_out = ScriptedOutbound::new(vec![
        ok_json(
            200,
            json!({"name":"Cover","version":"12","lastModified":"2026-09-25T00:00:00Z","nodes":{"1:2":{"document":{"id":"1:2","name":"Hero","type":"FRAME"}}}}),
        ),
        ok_json(
            200,
            json!({"images":{"1:2":"https://s3-alpha.figma.com/render?sig=secret"}}),
        ),
    ]);
    let figma_res = execute_provider(
        &parse_runtime_action(
            &json!({"providerId":"figma","action":"design.inspect","input":{"fileKey":"abcdefgh1234","nodeIds":["1:2"],"includeImages":true}}),
        )
        .unwrap(),
        &env,
        &figma_out,
    )
    .unwrap();
    assert_eq!(
        figma_res.response["images"]["1:2"],
        "https://s3-alpha.figma.com/render?sig=secret"
    );
    let receipt = figma_res.receipt_response.unwrap();
    assert_eq!(receipt["imageReadyNodeIds"], json!(["1:2"]));
    assert_eq!(receipt["transientValuesPersisted"], false);
    assert!(!receipt.to_string().contains("s3-alpha.figma.com"));

    let zoom_out = ScriptedOutbound::new(vec![
        ok_json(200, json!({"access_token":"zoom-secret-tok"})),
        ok_json(
            201,
            json!({"id":123456,"uuid":"u1","topic":"Rev","join_url":"https://zoom.us/j/123456","start_url":"https://zoom.us/s/host-secret","duration":45}),
        ),
    ]);
    let zoom_res = execute_provider(
        &parse_runtime_action(
            &json!({"providerId":"zoom","action":"meeting.create","input":{"topic":"Rev","startTime":"2026-10-02T14:00:00+09:00","durationMinutes":45}}),
        )
        .unwrap(),
        &env,
        &zoom_out,
    )
    .unwrap();
    assert_eq!(zoom_res.response["joinUrl"], "https://zoom.us/j/123456");
    assert!(!zoom_res.response.to_string().contains("host-secret"));
    assert!(!zoom_res.response.to_string().contains("zoom-secret-tok"));

    let naver_out = ScriptedOutbound::new(vec![ok_json(
        200,
        json!({"startDate":"2026-09-01","endDate":"2026-09-25","timeUnit":"date","results":[{"title":"w"}]}),
    )]);
    assert_eq!(
        execute_provider(
            &parse_runtime_action(
                &json!({"providerId":"naver-datalab","action":"trends.read","input":{"startDate":"2026-09-01","endDate":"2026-09-25","timeUnit":"date","keywordGroups":[{"groupName":"w","keywords":["w"]}]}}),
            )
            .unwrap(),
            &env,
            &naver_out,
        )
        .unwrap()
        .response["source"],
        "Naver DataLab"
    );

    let wiki_out = ScriptedOutbound::new(vec![ok_json(
        200,
        json!({"search":[{"id":"Q1","label":"Work","description":"series"}]}),
    )]);
    assert_eq!(
        execute_provider(
            &parse_runtime_action(
                &json!({"providerId":"wikidata","action":"trends.read","input":{"query":"Work","language":"en","limit":5}}),
            )
            .unwrap(),
            &env,
            &wiki_out,
        )
        .unwrap()
        .response["results"][0]["url"],
        "https://www.wikidata.org/wiki/Q1"
    );

    let books_out = ScriptedOutbound::new(vec![ok_json(
        200,
        json!({"totalItems":1,"items":[{"id":"b1","volumeInfo":{"title":"Novel","authors":["Auth"],"infoLink":"https://books.google.com/b1"}}]}),
    )]);
    assert_eq!(
        execute_provider(
            &parse_runtime_action(
                &json!({"providerId":"google-books","action":"trends.read","input":{"query":"Novel"}}),
            )
            .unwrap(),
            &env,
            &books_out,
        )
        .unwrap()
        .response["totalItems"],
        1
    );
}

#[test]
fn runtime_execute_lifecycle_lock_free_replay_uncertain_quota_and_receipts() {
    assert_eq!(
        resolve_daily_limit(&env_from_pairs(&[])).unwrap(),
        DEFAULT_DAILY_LIMIT
    );
    assert_eq!(
        resolve_daily_limit(&env_from_pairs(&[(DAILY_LIMIT_ENV, "25")])).unwrap(),
        25
    );
    for bad in ["0", "1001", "1.5", "-1", "abc"] {
        assert!(resolve_daily_limit(&env_from_pairs(&[(DAILY_LIMIT_ENV, bad)])).is_err());
    }
    let (start, reset) = utc_day_window(NOW_MS + 12_345);
    assert_eq!(start, NOW_MS);
    assert_eq!(reset, NOW_MS + 86_400_000);

    let unconfirmed = make_request(
        HttpMethod::Post,
        "/api/integrations/runtime-connectors/execute",
        Some(&json!({
            "projectId": "proj-1",
            "mutationId": MUTATION_1,
            "dryRun": false,
            "confirm": false,
            "request": { "providerId": "wikidata", "action": "trends.read", "input": { "query": "Test" } }
        })),
    );
    assert_eq!(parse_execute_input(&unconfirmed).expect_err("expected error").status, 400);

    let ledger = Arc::new(Mutex::new(IntegrationPlatformLedger::default()));
    let outbound = Arc::new(
        ScriptedOutbound::new(vec![
            ok_json(200, json!({"search": [{"id": "Q42", "label": "Toon"}]})),
            ok_json(400, json!({"error": "bad"})),
            ok_json(200, json!({"search": [{"id": "Q43", "label": "RetryOk"}]})),
            Err(OutboundError::Timeout),
        ])
        .with_ledger_probe(Arc::clone(&ledger)),
    );
    let outbound_dyn: Arc<dyn OutboundHttpClient> = outbound.clone();
    let state = build_state(outbound_dyn);
    seed_work(
        &state,
        "proj-1",
        "user-1",
        &[("viewer-1", "viewer", "accepted")],
    );

    let env = env_from_pairs(&[
        (DAILY_LIMIT_ENV, "3"),
        (
            "SLACK_WEBHOOK_URL",
            "https://hooks.slack.com/services/X/Y/Z",
        ),
    ]);

    // GET /api/integrations/runtime-connectors
    let conn_req = make_request(
        HttpMethod::Get,
        "/api/integrations/runtime-connectors",
        None,
    );
    assert_eq!(
        handle_with_env(&state, &ledger, &conn_req, &auth_ctx(None), &env, NOW_MS)
            .err().expect("expected error")
            .status,
        401
    );
    let conn_res = handle_with_env(
        &state,
        &ledger,
        &conn_req,
        &auth_ctx(Some("user-1")),
        &env,
        NOW_MS,
    )
    .unwrap()
    .unwrap();
    assert_eq!(conn_res.status, 200);
    assert_eq!(
        header_value(&conn_res, "cache-control"),
        Some("private, no-store, max-age=0")
    );
    assert_eq!(
        response_json(&conn_res)["connectors"]
            .as_array()
            .unwrap()
            .len(),
        11
    );

    // Project access checks: 404 missing, 403 stranger, 403 viewer on write
    let missing_req = make_request(
        HttpMethod::Post,
        "/api/integrations/runtime-connectors/execute",
        Some(&json!({
            "projectId": "missing-proj", "mutationId": MUTATION_1, "dryRun": true,
            "request": { "providerId": "wikidata", "action": "trends.read", "input": { "query": "Work" } }
        })),
    );
    assert_eq!(
        handle_with_env(
            &state,
            &ledger,
            &missing_req,
            &auth_ctx(Some("user-1")),
            &env,
            NOW_MS
        )
        .err().expect("expected error")
        .status,
        404
    );
    let stranger_req = make_request(
        HttpMethod::Get,
        "/api/integrations/runtime-connectors/receipts?projectId=proj-1",
        None,
    );
    assert_eq!(
        handle_with_env(
            &state,
            &ledger,
            &stranger_req,
            &auth_ctx(Some("stranger-1")),
            &env,
            NOW_MS
        )
        .err().expect("expected error")
        .status,
        403
    );
    let viewer_write = make_request(
        HttpMethod::Post,
        "/api/integrations/runtime-connectors/execute",
        Some(&json!({
            "projectId": "proj-1", "mutationId": MUTATION_1, "dryRun": true,
            "request": { "providerId": "slack", "action": "message.send", "input": { "text": "Hi" } }
        })),
    );
    assert_eq!(
        handle_with_env(
            &state,
            &ledger,
            &viewer_write,
            &auth_ctx(Some("viewer-1")),
            &env,
            NOW_MS
        )
        .err().expect("expected error")
        .status,
        403
    );

    // Dry-run writes 0 receipts and executes 0 outbound requests
    let dry_req = make_request(
        HttpMethod::Post,
        "/api/integrations/runtime-connectors/execute",
        Some(&json!({
            "projectId": "proj-1", "mutationId": MUTATION_1, "dryRun": true,
            "request": { "providerId": "wikidata", "action": "trends.read", "input": { "query": "Work" } }
        })),
    );
    let dry_res = handle_with_env(
        &state,
        &ledger,
        &dry_req,
        &auth_ctx(Some("user-1")),
        &env,
        NOW_MS,
    )
    .unwrap()
    .unwrap();
    assert_eq!(
        response_json(&dry_res)["schema"],
        "toonstudio.integration-runtime-plan/1"
    );
    assert_eq!(outbound.call_count(), 0);
    assert!(ledger.lock().unwrap().receipts.is_empty());

    // Unconfigured provider -> 503
    ledger
        .lock()
        .unwrap()
        .register_standalone_project("admin-proj", "admin-work", "admin-1");
    let uncfg_req = make_request(
        HttpMethod::Post,
        "/api/integrations/runtime-connectors/execute",
        Some(&json!({
            "projectId": "admin-proj", "mutationId": MUTATION_1, "dryRun": false, "confirm": true,
            "request": { "providerId": "notion", "action": "task.upsert", "input": { "dataSourceId": "ds-1", "title": "QA" } }
        })),
    );
    let uncfg_503 = handle_with_env(
        &state,
        &ledger,
        &uncfg_req,
        &auth_ctx(Some("admin-1")),
        &env,
        NOW_MS,
    )
    .err().expect("expected error");
    assert_eq!(uncfg_503.status, 503);
    assert_eq!(uncfg_503.body["code"], "notion_not_configured");

    // Live execute + lock-free proof + idempotent replay + digest mismatch 409
    let live_req = make_request(
        HttpMethod::Post,
        "/api/integrations/runtime-connectors/execute",
        Some(&json!({
            "projectId": "proj-1", "mutationId": MUTATION_1, "dryRun": false, "confirm": true,
            "request": { "providerId": "wikidata", "action": "trends.read", "input": { "query": "Work" } }
        })),
    );
    let live_res = handle_with_env(
        &state,
        &ledger,
        &live_req,
        &auth_ctx(Some("user-1")),
        &env,
        NOW_MS,
    )
    .unwrap()
    .unwrap();
    assert_eq!(live_res.status, 201);
    assert_eq!(response_json(&live_res)["replayed"], false);
    assert!(outbound.lock_was_free.load(Ordering::SeqCst));
    assert_eq!(outbound.call_count(), 1);

    let replay_res = handle_with_env(
        &state,
        &ledger,
        &live_req,
        &auth_ctx(Some("user-1")),
        &env,
        NOW_MS + 1_000,
    )
    .unwrap()
    .unwrap();
    assert_eq!(response_json(&replay_res)["replayed"], true);
    assert_eq!(outbound.call_count(), 1);

    let conflict_req = make_request(
        HttpMethod::Post,
        "/api/integrations/runtime-connectors/execute",
        Some(&json!({
            "projectId": "proj-1", "mutationId": MUTATION_1, "dryRun": false, "confirm": true,
            "request": { "providerId": "wikidata", "action": "trends.read", "input": { "query": "Other" } }
        })),
    );
    let conflict_err = handle_with_env(
        &state,
        &ledger,
        &conflict_req,
        &auth_ctx(Some("user-1")),
        &env,
        NOW_MS + 2_000,
    )
    .err().expect("expected error");
    assert_eq!(conflict_err.status, 409);
    assert_eq!(conflict_err.body["code"], "idempotency_key_reuse");

    // Failed external call -> retry allowed -> succeeds
    let retry_req = make_request(
        HttpMethod::Post,
        "/api/integrations/runtime-connectors/execute",
        Some(&json!({
            "projectId": "proj-1", "mutationId": MUTATION_2, "dryRun": false, "confirm": true,
            "request": { "providerId": "wikidata", "action": "trends.read", "input": { "query": "Second" } }
        })),
    );
    let fail_err = handle_with_env(
        &state,
        &ledger,
        &retry_req,
        &auth_ctx(Some("user-1")),
        &env,
        NOW_MS + 3_000,
    )
    .err().expect("expected error");
    assert_eq!(fail_err.status, 502);
    assert_eq!(fail_err.body["state"], "failed");
    let retry_ok = handle_with_env(
        &state,
        &ledger,
        &retry_req,
        &auth_ctx(Some("user-1")),
        &env,
        NOW_MS + 4_000,
    )
    .unwrap()
    .unwrap();
    assert_eq!(response_json(&retry_ok)["state"], "succeeded");

    // Timeout -> uncertain 502, repeat -> 409 integration_uncertain without outbound retry
    let timeout_req = make_request(
        HttpMethod::Post,
        "/api/integrations/runtime-connectors/execute",
        Some(&json!({
            "projectId": "proj-1", "mutationId": "33333333-3333-4333-8333-333333333333", "dryRun": false, "confirm": true,
            "request": { "providerId": "wikidata", "action": "trends.read", "input": { "query": "Timeout" } }
        })),
    );
    let timeout_err = handle_with_env(
        &state,
        &ledger,
        &timeout_req,
        &auth_ctx(Some("user-1")),
        &env,
        NOW_MS + 5_000,
    )
    .err().expect("expected error");
    assert_eq!(timeout_err.status, 502);
    assert_eq!(timeout_err.body["state"], "uncertain");
    let uncertain_409 = handle_with_env(
        &state,
        &ledger,
        &timeout_req,
        &auth_ctx(Some("user-1")),
        &env,
        NOW_MS + 5_500,
    )
    .err().expect("expected error");
    assert_eq!(uncertain_409.status, 409);
    assert_eq!(uncertain_409.body["code"], "integration_uncertain");
    assert_eq!(outbound.call_count(), 4);

    // 4th distinct mutation exceeds DAILY_LIMIT=3 -> 429
    let quota_req = make_request(
        HttpMethod::Post,
        "/api/integrations/runtime-connectors/execute",
        Some(&json!({
            "projectId": "proj-1", "mutationId": "44444444-4444-4444-8444-444444444444", "dryRun": false, "confirm": true,
            "request": { "providerId": "wikidata", "action": "trends.read", "input": { "query": "Fourth" } }
        })),
    );
    let quota_err = handle_with_env(
        &state,
        &ledger,
        &quota_req,
        &auth_ctx(Some("user-1")),
        &env,
        NOW_MS + 6_000,
    )
    .err().expect("expected error");
    assert_eq!(quota_err.status, 429);
    assert_eq!(
        quota_err.body["code"],
        "integration_runtime_daily_quota_exceeded"
    );
    assert_eq!(quota_err.body["limit"], 3);

    // Receipts list returns newest first scoped to actor & project
    let list_req = make_request(
        HttpMethod::Get,
        "/api/integrations/runtime-connectors/receipts?projectId=proj-1&limit=10",
        None,
    );
    let list_res = handle_with_env(
        &state,
        &ledger,
        &list_req,
        &auth_ctx(Some("user-1")),
        &env,
        NOW_MS + 7_000,
    )
    .unwrap()
    .unwrap();
    let receipts = response_json(&list_res)["receipts"]
        .as_array()
        .unwrap()
        .clone();
    assert_eq!(receipts.len(), 3);
    assert_eq!(receipts[0]["state"], "uncertain");
    assert_eq!(receipts[1]["mutationId"], MUTATION_2);
    assert_eq!(receipts[2]["mutationId"], MUTATION_1);
    assert_eq!(outbound.recorded_calls().len(), 4);
}

#[test]
fn figma_replay_redacts_transient_images_and_pending_returns_409() {
    let ledger = Arc::new(Mutex::new(IntegrationPlatformLedger::default()));
    let outbound = Arc::new(ScriptedOutbound::new(vec![
        ok_json(
            200,
            json!({"name":"Sheet","version":"7","lastModified":"2026-09-25T00:00:00Z","nodes":{"1:2":{"document":{"id":"1:2","name":"Cover","type":"FRAME"}}}}),
        ),
        ok_json(
            200,
            json!({"images":{"1:2":"https://s3-alpha.figma.com/signed?token=secret-url"}}),
        ),
    ]));
    let outbound_dyn: Arc<dyn OutboundHttpClient> = outbound.clone();
    let state = build_state(outbound_dyn);
    seed_work(&state, "figma-proj", "admin-1", &[]);
    let env = env_from_pairs(&[("FIGMA_ACCESS_TOKEN", "figma-secret")]);

    let req = make_request(
        HttpMethod::Post,
        "/api/integrations/runtime-connectors/execute",
        Some(&json!({
            "projectId": "figma-proj",
            "mutationId": MUTATION_1,
            "dryRun": false,
            "confirm": true,
            "request": {
                "providerId": "figma",
                "action": "design.inspect",
                "input": { "fileKey": "abcdefgh1234", "nodeIds": ["1:2"], "includeImages": true }
            }
        })),
    );
    let first = handle_with_env(
        &state,
        &ledger,
        &req,
        &auth_ctx(Some("admin-1")),
        &env,
        NOW_MS,
    )
    .unwrap()
    .unwrap();
    let first_json = response_json(&first);
    assert_eq!(first_json["transientResult"], true);
    assert_eq!(first_json["replayed"], false);
    assert!(first_json["result"]["images"]["1:2"]
        .as_str()
        .unwrap()
        .contains("signed?token=secret-url"));

    let replay = handle_with_env(
        &state,
        &ledger,
        &req,
        &auth_ctx(Some("admin-1")),
        &env,
        NOW_MS + 1_000,
    )
    .unwrap()
    .unwrap();
    let replay_json = response_json(&replay);
    assert_eq!(replay_json["replayed"], true);
    assert_eq!(replay_json["transientResult"], true);
    assert_eq!(replay_json["result"]["imageReadyNodeIds"], json!(["1:2"]));
    assert_eq!(replay_json["result"]["transientValuesPersisted"], false);
    assert!(!replay_json.to_string().contains("secret-url"));
    assert_eq!(outbound.call_count(), 2);

    // Pending receipt rejects concurrent retry with 409 integration_pending
    let key = IntegrationPlatformLedger::receipt_key("figma-proj", "admin-1", MUTATION_1);
    ledger.lock().unwrap().receipts.get_mut(&key).unwrap().state = "pending".into();
    let pending_err = handle_with_env(
        &state,
        &ledger,
        &req,
        &auth_ctx(Some("admin-1")),
        &env,
        NOW_MS + 2_000,
    )
    .err().expect("expected error");
    assert_eq!(pending_err.status, 409);
    assert_eq!(pending_err.body["code"], "integration_pending");
    assert_eq!(pending_err.body["state"], "pending");

    // L3: dot-segment / slash traversal rejected in Notion pageId, Trello cardId, Zoom userId
    for bad_payload in [
        json!({"providerId":"notion","action":"task.upsert","input":{"dataSourceId":"ds-1","pageId":"..","title":"T"}}),
        json!({"providerId":"trello","action":"task.upsert","input":{"listId":"l-1","cardId":"a/b","title":"T"}}),
        json!({"providerId":"zoom","action":"meeting.create","input":{"userId":"..","topic":"T","startTime":"2026-10-02T14:00:00+09:00","durationMinutes":30}}),
    ] {
        assert_eq!(parse_runtime_action(&bad_payload).expect_err("dot/slash rejected").status, 400);
    }
}
