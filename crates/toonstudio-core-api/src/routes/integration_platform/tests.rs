#![forbid(unsafe_code)]
//! 외부 연동 플랫폼(카탈로그·레시피·런타임 요약·검증·게시 패키지·피드·권한 정책·전송 보안) 단위 테스트.

use std::collections::{BTreeSet, HashMap, VecDeque};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};

use bytes::Bytes;
use serde_json::{json, Value};

use super::access_policy::{
    parse_operator_grants, IntegrationRuntimeAccessPolicy, OperatorAccessDecision,
};
use super::catalog_definitions::{
    INTEGRATION_ACTIONS, INTEGRATION_CATEGORIES, INTEGRATION_EVENTS,
    INTEGRATION_PROVIDER_DEFINITIONS,
};
use super::runtime_connectors::{connector_status, INTEGRATION_RUNTIME_PROVIDER_IDS};
use super::runtime_schema::parse_runtime_action;
use super::runtime_service::integration_runtime_digest;
use super::runtime_transport::{request_external, ExternalHttpRequest, ProviderError};
use super::{
    handle_public_developer_manifest, handle_with_env, matches_path, IntegrationPlatformLedger,
    RuntimeReceiptRecord,
};
use crate::aes_gcm::VerifiedSession;
use crate::config::ServerConfig;
use crate::http_types::{
    parse_request_target, HttpMethod, HttpRequest, HttpResponse, ResponseBody,
};
use crate::outbound_http::{OutboundError, OutboundHttpClient, OutboundRequest, OutboundResponse};
use crate::routes::creator_studio_store::{TeamMemberRecord, WorkRecord};
use crate::routes::domain_store::Ledger;
use crate::routes::CoreState;
use crate::security_middleware::RequestContext;
use crate::storage::{CoreStorage, InMemoryStorage};
use crate::storage_types::UserRecord;

pub(super) const NOW_MS: u64 = 1_790_294_400_000; // 2026-09-25T00:00:00.000Z
pub(super) const MUTATION_1: &str = "11111111-1111-4111-8111-111111111111";
pub(super) const MUTATION_2: &str = "22222222-2222-4222-8222-222222222222";

pub(super) struct ScriptedOutbound {
    responses: Mutex<VecDeque<Result<OutboundResponse, OutboundError>>>,
    calls: Mutex<Vec<OutboundRequest>>,
    ledger_probe: Option<Arc<Mutex<IntegrationPlatformLedger>>>,
    pub lock_was_free: AtomicBool,
}

impl ScriptedOutbound {
    pub(super) fn new(responses: Vec<Result<OutboundResponse, OutboundError>>) -> Self {
        Self {
            responses: Mutex::new(responses.into()),
            calls: Mutex::new(Vec::new()),
            ledger_probe: None,
            lock_was_free: AtomicBool::new(true),
        }
    }

    pub(super) fn with_ledger_probe(
        mut self,
        ledger: Arc<Mutex<IntegrationPlatformLedger>>,
    ) -> Self {
        self.ledger_probe = Some(ledger);
        self
    }

    pub(super) fn call_count(&self) -> usize {
        self.calls.lock().unwrap().len()
    }

    pub(super) fn recorded_calls(&self) -> Vec<OutboundRequest> {
        self.calls.lock().unwrap().clone()
    }
}

impl OutboundHttpClient for ScriptedOutbound {
    fn execute(&self, req: &OutboundRequest) -> Result<OutboundResponse, OutboundError> {
        if let Some(probe) = &self.ledger_probe {
            if probe.try_lock().is_err() {
                self.lock_was_free.store(false, Ordering::SeqCst);
            }
        }
        self.calls.lock().unwrap().push(req.clone());
        self.responses
            .lock()
            .unwrap()
            .pop_front()
            .unwrap_or(Err(OutboundError::Network))
    }
}

pub(super) fn ok_json(status: u16, value: Value) -> Result<OutboundResponse, OutboundError> {
    Ok(OutboundResponse {
        status,
        headers: vec![("Content-Type".into(), "application/json".into())],
        body: Bytes::from(value.to_string()),
    })
}

pub(super) fn ok_text(status: u16, text: &str) -> Result<OutboundResponse, OutboundError> {
    Ok(OutboundResponse {
        status,
        headers: vec![("Content-Type".into(), "text/plain".into())],
        body: Bytes::from(text.to_string()),
    })
}

pub(super) fn make_request(method: HttpMethod, target: &str, body: Option<&Value>) -> HttpRequest {
    let (path, normalized_lower_path, raw_query, query) = parse_request_target(target);
    HttpRequest {
        method,
        raw_target: target.to_string(),
        path,
        normalized_lower_path,
        raw_query,
        query,
        headers: Vec::new(),
        body: body
            .map(|v| Bytes::from(v.to_string()))
            .unwrap_or_default(),
    }
}

pub(super) fn auth_ctx(user_id: Option<&str>) -> RequestContext {
    RequestContext {
        request_id: "req-test-1".to_string(),
        auth_user: user_id.map(|id| VerifiedSession {
            user_id: id.to_string(),
            session_version: 1,
            expires_at_ms: NOW_MS + 3_600_000,
        }),
        auth_source: None,
    }
}

fn seed_user(storage: &InMemoryStorage, id: &str, role: &str) {
    let _ = storage.create_user(UserRecord {
        id: id.to_string(),
        email: format!("{id}@example.test"),
        name: Some(id.to_string()),
        image: None,
        avatar: String::new(),
        role: role.to_string(),
        password_hash: None,
        email_verified_at: None,
        status: "active".to_string(),
        session_version: 1,
        linked_providers: BTreeSet::new(),
        created_at: "2026-09-01T00:00:00.000Z".to_string(),
        bio: None,
        creator_role_profile: None,
        region_settings: None,
        deleted_at: None,
    });
}

pub(super) fn seed_work(
    state: &CoreState,
    work_id: &str,
    owner: &str,
    members: &[(&str, &str, &str)],
) {
    let mut guard = state.creator_studio.inner.write().unwrap();
    guard.works.insert(
        work_id.to_string(),
        WorkRecord {
            id: work_id.to_string(),
            author_id: owner.to_string(),
            series_id: None,
            title: "테스트 작품".to_string(),
            synopsis: String::new(),
            format: "webtoon".to_string(),
            status: "draft".to_string(),
            visibility: "private".to_string(),
            tags: Vec::new(),
            content: json!({}),
            likes: BTreeSet::new(),
            bookmarks: BTreeSet::new(),
            current_revision: 1,
            scheduled_publish_at: None,
            created_at: "2026-09-01T00:00:00.000Z".to_string(),
            updated_at: "2026-09-01T00:00:00.000Z".to_string(),
        },
    );
    guard.team_members.insert(
        work_id.to_string(),
        members
            .iter()
            .map(|(uid, role, status)| TeamMemberRecord {
                work_id: work_id.to_string(),
                user_id: (*uid).to_string(),
                role: (*role).to_string(),
                status: (*status).to_string(),
                invited_by: owner.to_string(),
                invited_at: "2026-09-01T00:00:00.000Z".to_string(),
                responded_at: None,
            })
            .collect(),
    );
}

pub(super) fn build_state(outbound: Arc<dyn OutboundHttpClient>) -> CoreState {
    let storage = Arc::new(InMemoryStorage::new());
    seed_user(&storage, "admin-1", "admin");
    seed_user(&storage, "op-1", "operator");
    seed_user(&storage, "user-1", "user");
    seed_user(&storage, "viewer-1", "user");
    seed_user(&storage, "stranger-1", "user");
    let cfg = ServerConfig::from_env_map(|_| None).unwrap();
    CoreState::with_storage(cfg, storage, "in-memory").with_outbound(outbound)
}

pub(super) fn response_json(res: &HttpResponse) -> Value {
    let ResponseBody::Bytes(bytes) = &res.body else {
        panic!("expected bytes response");
    };
    serde_json::from_slice(bytes).unwrap()
}

pub(super) fn header_value<'a>(res: &'a HttpResponse, name: &str) -> Option<&'a str> {
    res.headers
        .iter()
        .find_map(|(k, v)| k.eq_ignore_ascii_case(name).then_some(v.as_ref()))
}

pub(super) fn env_from_pairs<'a>(
    pairs: &'a [(&'a str, &'a str)],
) -> impl Fn(&str) -> Option<String> + 'a {
    let map: HashMap<&str, &str> = pairs.iter().copied().collect();
    move |key: &str| map.get(key).map(|v| (*v).to_string())
}

#[test]
fn matches_path_manifest_and_ledger_validation() {
    assert!(matches_path("/api/integrations"));
    assert!(matches_path("/api/integrations/"));
    assert!(matches_path("/api/integrations/catalog"));
    assert!(matches_path("/api/integrations/runtime-connectors/execute"));
    assert!(!matches_path("/api/integrations-extra"));
    assert!(!matches_path("/api/other"));

    let mut req = make_request(
        HttpMethod::Get,
        "/api/integrations/developer-manifest",
        None,
    );
    let res = handle_public_developer_manifest(&req).unwrap();
    assert_eq!(res.status, 200);
    assert_eq!(
        header_value(&res, "cache-control"),
        Some("public, max-age=300, s-maxage=300")
    );
    let etag = header_value(&res, "etag").unwrap().to_string();
    req.headers.push(("if-none-match".into(), etag));
    assert_eq!(handle_public_developer_manifest(&req).unwrap().status, 304);

    let mut ledger = IntegrationPlatformLedger::default();
    assert!(ledger.valid());
    let key = IntegrationPlatformLedger::receipt_key("project-1", "user-1", MUTATION_1);
    ledger.receipts.insert(
        key.clone(),
        RuntimeReceiptRecord {
            project_id: "project-1".into(),
            actor_user_id: "user-1".into(),
            mutation_id: MUTATION_1.into(),
            provider: "wikidata".into(),
            operation: "trends.read".into(),
            request_digest: integration_runtime_digest(&json!({"a": 1})),
            state: "succeeded".into(),
            external_id: None,
            error_code: None,
            response: Some(json!({"state": "succeeded"})),
            created_at_ms: NOW_MS,
            updated_at_ms: NOW_MS,
        },
    );
    assert!(ledger.valid());
    ledger.receipts.get_mut(&key).unwrap().response = None;
    assert!(!ledger.valid());
}

#[test]
fn catalog_recipes_and_runtime_enforce_auth_and_env_status() {
    assert_eq!(INTEGRATION_PROVIDER_DEFINITIONS.len(), 49);
    assert_eq!(INTEGRATION_CATEGORIES.len(), 9);
    assert_eq!(INTEGRATION_EVENTS.len(), 14);
    assert_eq!(INTEGRATION_ACTIONS.len(), 14);
    assert_eq!(INTEGRATION_RUNTIME_PROVIDER_IDS.len(), 11);

    let state = build_state(Arc::new(ScriptedOutbound::new(vec![])));
    let ledger = Mutex::new(IntegrationPlatformLedger::default());
    let env = env_from_pairs(&[
        ("SLACK_CLIENT_ID", "cid"),
        ("SLACK_CLIENT_SECRET", "super-secret-val"),
        ("SLACK_SIGNING_SECRET", "signing-secret-val"),
        ("TIKTOK_CLIENT_KEY", "tk-key"),
        ("TIKTOK_CLIENT_SECRET", "tk-secret"),
    ]);

    let cat_req = make_request(HttpMethod::Get, "/api/integrations/catalog", None);
    assert_eq!(
        handle_with_env(&state, &ledger, &cat_req, &auth_ctx(None), &env, NOW_MS)
            .err().expect("expected error")
            .status,
        401
    );
    let cat_res = handle_with_env(
        &state,
        &ledger,
        &cat_req,
        &auth_ctx(Some("user-1")),
        &env,
        NOW_MS,
    )
    .unwrap()
    .unwrap();
    assert_eq!(cat_res.status, 200);
    assert_eq!(
        header_value(&cat_res, "cache-control"),
        Some("private, no-store, max-age=0")
    );
    let cat_body = response_json(&cat_res);
    assert!(!cat_body.to_string().contains("super-secret-val"));
    let providers = cat_body["providers"].as_array().unwrap();
    assert_eq!(providers.len(), 49);
    let find_p = |id: &str| providers.iter().find(|p| p["id"] == id).unwrap();
    assert_eq!(find_p("slack")["status"], "ready");
    assert_eq!(find_p("external-webtoon-platforms")["status"], "manual");
    assert_eq!(find_p("tiktok")["configured"], true);
    assert_eq!(find_p("tiktok")["status"], "approval-required");
    assert_eq!(find_p("tiktok")["executable"], false);

    let rec_req = make_request(HttpMethod::Get, "/api/integrations/recipes", None);
    let rec_res = handle_with_env(
        &state,
        &ledger,
        &rec_req,
        &auth_ctx(Some("user-1")),
        &env,
        NOW_MS,
    )
    .unwrap()
    .unwrap();
    let rec_body = response_json(&rec_res);
    assert_eq!(rec_body["events"].as_array().unwrap().len(), 14);
    assert_eq!(rec_body["actions"].as_array().unwrap().len(), 14);
    assert_eq!(rec_body["templates"].as_array().unwrap().len(), 10);

    let rt_req = make_request(HttpMethod::Get, "/api/integrations/runtime", None);
    assert_eq!(
        handle_with_env(&state, &ledger, &rt_req, &auth_ctx(None), &env, NOW_MS)
            .err().expect("expected error")
            .status,
        401
    );
    assert_eq!(
        handle_with_env(
            &state,
            &ledger,
            &rt_req,
            &auth_ctx(Some("user-1")),
            &env,
            NOW_MS
        )
        .err().expect("expected error")
        .status,
        403
    );
    let rt_admin = handle_with_env(
        &state,
        &ledger,
        &rt_req,
        &auth_ctx(Some("admin-1")),
        &env,
        NOW_MS,
    )
    .unwrap()
    .unwrap();
    assert_eq!(rt_admin.status, 200);
    assert_eq!(response_json(&rt_admin)["totalProviders"], 49);
    assert_eq!(
        handle_with_env(
            &state,
            &ledger,
            &rt_req,
            &auth_ctx(Some("op-1")),
            &env,
            NOW_MS
        )
        .unwrap()
        .unwrap()
        .status,
        200
    );
}

#[test]
fn validate_recipe_publish_package_and_feed_preview_match_contract() {
    let state = build_state(Arc::new(ScriptedOutbound::new(vec![])));
    let ledger = Mutex::new(IntegrationPlatformLedger::default());
    let empty_env = env_from_pairs(&[]);
    let user = auth_ctx(Some("user-1"));

    let val_req = make_request(
        HttpMethod::Post,
        "/api/integrations/automation/validate",
        Some(&json!({
            "name": "Review handoff",
            "trigger": "review.requested",
            "actions": [
                { "type": "meeting.create", "providerId": "zoom" },
                { "type": "message.send", "providerId": "slack" }
            ]
        })),
    );
    let val_res = handle_with_env(&state, &ledger, &val_req, &user, &empty_env, NOW_MS)
        .unwrap()
        .unwrap();
    assert_eq!(val_res.status, 201);
    let val_json = response_json(&val_res);
    assert_eq!(val_json["valid"], true);
    assert_eq!(val_json["executable"], false);
    assert_eq!(val_json["warnings"].as_array().unwrap().len(), 2);
    assert_eq!(val_json["recipeDigest"].as_str().unwrap().len(), 64);

    let pkg_req = make_request(
        HttpMethod::Post,
        "/api/integrations/publish/package",
        Some(&json!({
            "projectId": "project-1",
            "title": "Episode 12",
            "description": "Release notes",
            "canonicalUrl": "https://example.com/episodes/12",
            "channels": ["youtube", "external-webtoon-platforms", "rss-json-feed", "youtube"],
            "tags": ["webtoon", "webtoon", "action"]
        })),
    );
    let pkg_res = handle_with_env(&state, &ledger, &pkg_req, &user, &empty_env, NOW_MS)
        .unwrap()
        .unwrap();
    assert_eq!(pkg_res.status, 201);
    let pkg_json = response_json(&pkg_res);
    assert_eq!(pkg_json["schema"], "toonstudio.publish-package/1");
    assert_eq!(pkg_json["ready"], true);
    assert_eq!(pkg_json["directlyExecutable"], false);
    assert_eq!(pkg_json["tags"], json!(["webtoon", "action"]));
    assert_eq!(pkg_json["channels"].as_array().unwrap().len(), 3);
    assert_eq!(pkg_json["channels"][1]["mode"], "manual-handoff");

    let feed_req = make_request(
        HttpMethod::Post,
        "/api/integrations/feeds/preview",
        Some(&json!({
            "title": "Creator & Studio",
            "homePageUrl": "https://example.com/creator",
            "feedUrl": "https://example.com/creator/feed.xml",
            "description": "New <episodes>",
            "items": [{
                "id": "episode-1",
                "url": "https://example.com/creator/1",
                "title": "One & Only",
                "summary": "<script>not markup</script>",
                "datePublished": "2026-09-25T00:00:00+09:00"
            }]
        })),
    );
    let feed_res = handle_with_env(&state, &ledger, &feed_req, &user, &empty_env, NOW_MS)
        .unwrap()
        .unwrap();
    assert_eq!(feed_res.status, 201);
    let feed_json = response_json(&feed_res);
    let rss = feed_json["rss"].as_str().unwrap();
    assert!(rss.contains("Creator &amp; Studio"));
    assert!(rss.contains("&lt;script&gt;not markup&lt;/script&gt;"));
    assert!(rss.contains("<pubDate>Thu, 24 Sep 2026 15:00:00 GMT</pubDate>"));
    assert_eq!(
        feed_json["jsonFeed"]["version"],
        "https://jsonfeed.org/version/1.1"
    );
    assert_eq!(feed_json["activityPub"][0]["type"], "Create");
    assert_eq!(feed_json["digest"].as_str().unwrap().len(), 64);
}

#[test]
fn operator_grants_parser_and_confused_deputy_policy_fail_closed() {
    let parsed = parse_operator_grants(Some(
        r#"[
            {"projectId":"p1","providerId":"notion","targets":["ds-a"]},
            {"projectId":"p1","providerId":"notion","targets":["ds-b"]},
            {"projectId":"p1","providerId":"slack"}
        ]"#,
    ));
    assert!(parsed.issue.is_none());
    assert_eq!(parsed.grants.len(), 2);
    assert_eq!(parsed.grants[0].targets, vec!["ds-a", "ds-b"]);

    for bad in [
        "{broken",
        r#"{"projectId":"p","providerId":"notion"}"#,
        r#"[{"projectId":"p","providerId":"unknown","targets":[]}]"#,
        r#"[{"projectId":"p","providerId":"notion","targets":["a"],"extra":true}]"#,
        r#"[{"projectId":"p","providerId":"notion","targets":[""]}]"#,
    ] {
        let res = parse_operator_grants(Some(bad));
        assert!(res.grants.is_empty(), "must fail closed for {bad}");
        assert!(res.issue.is_some());
    }
    let oversized = format!(
        "[{}]",
        (0..2_000)
            .map(|i| format!(r#"{{"projectId":"project-{i}","providerId":"slack"}}"#))
            .collect::<Vec<_>>()
            .join(",")
    );
    assert!(parse_operator_grants(Some(&oversized)).grants.is_empty());

    let dashed_uuid = "0b1c2d3e-4f50-4a6b-8c7d-9e0f1a2b3c4d";
    let grants_json = json!([
        { "projectId": "p1", "providerId": "notion", "targets": [dashed_uuid] },
        { "projectId": "p1", "providerId": "figma", "targets": ["AbCdEfGh12"] }
    ])
    .to_string();
    let grant_pairs = [("INTEGRATION_RUNTIME_OPERATOR_GRANTS", grants_json.as_str())];
    let env = env_from_pairs(&grant_pairs);
    let policy = IntegrationRuntimeAccessPolicy::from_env(&env);
    let empty_env = env_from_pairs(&[]);
    let empty_policy = IntegrationRuntimeAccessPolicy::from_env(&empty_env);

    let admin_calls = AtomicUsize::new(0);
    let wiki_action = parse_runtime_action(&json!({
        "providerId": "wikidata", "action": "trends.read", "input": { "query": "work" }
    }))
    .unwrap();
    let wiki_conn = connector_status("wikidata", &empty_env).unwrap();
    assert_eq!(
        empty_policy.authorize("p1", &wiki_action, &wiki_conn, || {
            admin_calls.fetch_add(1, Ordering::SeqCst);
            false
        }),
        OperatorAccessDecision::Allowed {
            basis: "not-required"
        }
    );
    assert_eq!(admin_calls.load(Ordering::SeqCst), 0);

    let notion_create = parse_runtime_action(&json!({
        "providerId": "notion", "action": "task.upsert",
        "input": { "dataSourceId": dashed_uuid.replace('-', "").to_uppercase(), "title": "QA" }
    }))
    .unwrap();
    let notion_update = parse_runtime_action(&json!({
        "providerId": "notion", "action": "task.upsert",
        "input": { "dataSourceId": dashed_uuid, "pageId": "page-1", "title": "QA" }
    }))
    .unwrap();
    let notion_conn = connector_status("notion", &empty_env).unwrap();

    assert!(matches!(
        empty_policy.authorize("p1", &notion_create, &notion_conn, || false),
        OperatorAccessDecision::Denied {
            code: "operator_connector_admin_only",
            ..
        }
    ));
    assert!(matches!(
        policy.authorize("p2", &notion_create, &notion_conn, || false),
        OperatorAccessDecision::Denied {
            code: "operator_connector_project_not_allowed",
            ..
        }
    ));
    assert!(matches!(
        policy.authorize("p1", &notion_update, &notion_conn, || false),
        OperatorAccessDecision::Denied {
            code: "operator_connector_object_update_admin_only",
            ..
        }
    ));
    assert_eq!(
        policy.authorize("p1", &notion_create, &notion_conn, || false),
        OperatorAccessDecision::Allowed {
            basis: "operator-grant"
        }
    );
    let figma_wrong_case = parse_runtime_action(&json!({
        "providerId": "figma", "action": "design.inspect", "input": { "fileKey": "abcdefgh12" }
    }))
    .unwrap();
    let figma_conn = connector_status("figma", &empty_env).unwrap();
    assert!(matches!(
        policy.authorize("p1", &figma_wrong_case, &figma_conn, || false),
        OperatorAccessDecision::Denied {
            code: "operator_connector_target_not_allowed",
            ..
        }
    ));
    assert_eq!(
        empty_policy.authorize("p1", &notion_update, &notion_conn, || true),
        OperatorAccessDecision::Allowed {
            basis: "administrator"
        }
    );
}

#[test]
fn transport_enforces_https_allowlist_no_redirects_and_bounds() {
    let dummy = ScriptedOutbound::new(vec![]);
    assert_eq!(
        request_external(
            &dummy,
            ExternalHttpRequest {
                url: "http://api.notion.com/v1/pages",
                method: "POST",
                allowed_hosts: &["api.notion.com"],
                headers: vec![],
                body: None,
                timeout_ms: 15_000,
                max_response_bytes: 1_048_576,
            },
        )
        .err()
        .unwrap(),
        ProviderError::external("external_url_rejected", None, false)
    );
    assert_eq!(dummy.call_count(), 0);

    let redirect_out = ScriptedOutbound::new(vec![Ok(OutboundResponse {
        status: 302,
        headers: vec![("Location".into(), "https://evil.test".into())],
        body: Bytes::new(),
    })]);
    assert_eq!(
        request_external(
            &redirect_out,
            ExternalHttpRequest {
                url: "https://api.notion.com/v1/pages",
                method: "POST",
                allowed_hosts: &["api.notion.com"],
                headers: vec![],
                body: None,
                timeout_ms: 15_000,
                max_response_bytes: 1_048_576,
            },
        )
        .err()
        .unwrap(),
        ProviderError::external("external_redirect_blocked", Some(302), true)
    );

    let throttled = ScriptedOutbound::new(vec![ok_json(429, json!({"error": "slow"}))]);
    assert_eq!(
        request_external(
            &throttled,
            ExternalHttpRequest {
                url: "https://api.linear.app/graphql",
                method: "POST",
                allowed_hosts: &["api.linear.app"],
                headers: vec![],
                body: Some("{}".into()),
                timeout_ms: 15_000,
                max_response_bytes: 1_048_576,
            },
        )
        .err()
        .unwrap(),
        ProviderError::external("external_http_429", Some(429), true)
    );
}
