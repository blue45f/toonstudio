#![forbid(unsafe_code)]
//! 제작 프로젝트 신규 결제 승인 차단 및 기존 증빙 보존 회귀 검증.

use super::*;
use crate::aes_gcm::VerifiedSession;
use crate::config::ServerConfig;
use crate::crypto::random_uuid_v4;
use crate::http_types::{parse_request_target, HttpMethod, ResponseBody};
use crate::outbound_http::{OutboundError, OutboundHttpClient, OutboundRequest, OutboundResponse};
use crate::storage::InMemoryStorage;
use crate::storage_types::UserRecord;
use serde_json::{json, Value};
use std::sync::{
    atomic::{AtomicUsize, Ordering},
    Arc,
};

#[derive(Default)]
struct DenyOutbound(AtomicUsize);
impl OutboundHttpClient for DenyOutbound {
    fn execute(&self, _req: &OutboundRequest) -> Result<OutboundResponse, OutboundError> {
        self.0.fetch_add(1, Ordering::SeqCst);
        Err(OutboundError::Network)
    }
}

fn req(method: HttpMethod, target: &str, body: Value) -> HttpRequest {
    let (path, normalized_lower_path, raw_query, query) = parse_request_target(target);
    HttpRequest {
        method,
        raw_target: target.into(),
        path,
        normalized_lower_path,
        raw_query,
        query,
        headers: vec![],
        body: body.to_string().into(),
    }
}

fn body_json(res: HttpResponse) -> Value {
    let ResponseBody::Bytes(bytes) = res.body else {
        panic!("expected JSON bytes")
    };
    serde_json::from_slice(&bytes).unwrap()
}

fn ctx(id: Option<&str>) -> RequestContext {
    RequestContext {
        request_id: "fixture-production-payment".into(),
        auth_user: id.map(|id| VerifiedSession {
            user_id: id.into(),
            session_version: 1,
            expires_at_ms: 9_999_999_999_999,
        }),
        auth_source: None,
    }
}

#[test]
fn production_native_new_toss_confirmation_is_blocked_before_provider_and_ledger_mutation() {
    let storage = Arc::new(InMemoryStorage::new());
    let outbound = Arc::new(DenyOutbound::default());
    let mut config = ServerConfig::from_env_map(|_| None).unwrap();
    config.node_env = "production".into();
    let state =
        CoreState::with_storage(config, storage, "in-memory").with_outbound(outbound.clone());
    for id in ["owner-fixture", "other-fixture"] {
        state
            .storage
            .create_user(UserRecord {
                id: id.into(),
                email: format!("{id}@example.test"),
                name: Some(id.into()),
                image: None,
                avatar: String::new(),
                role: "user".into(),
                status: "active".into(),
                password_hash: None,
                email_verified_at: Some("2026-12-01T00:00:00Z".into()),
                session_version: 1,
                linked_providers: Default::default(),
                created_at: "2026-12-01T00:00:00Z".into(),
                bio: None,
                creator_role_profile: None,
                region_settings: None,
                deleted_at: None,
            })
            .unwrap();
    }

    let owner = ctx(Some("owner-fixture"));
    let work = body_json(
        crate::routes::creator_studio::handle(
            &req(
                HttpMethod::Post,
                "/api/creator/works",
                json!({"title":"fixture","visibility":"private"}),
            ),
            &owner,
            state.storage.as_ref(),
            &state.creator_studio,
        )
        .unwrap()
        .unwrap(),
    );
    let work_id = work["work"]["id"].as_str().unwrap();
    let project_id = "project-fixture";
    let route = |req: HttpRequest, ctx: &RequestContext| {
        super::handle(
            &state,
            &state.production_collaboration,
            &state.production_presence,
            &req,
            ctx,
        )
    };
    let created = route(req(HttpMethod::Post, "/api/production/projects", json!({
        "projectId": project_id, "workId": work_id, "title":"fixture", "collaborationModel":"solo",
        "ownerPartyId":"owner-party", "ownerDisplayName":"Owner", "clientMutationId":random_uuid_v4()
    })), &owner).unwrap().unwrap();
    assert_eq!(created.status, 201);
    // Seed existing verified evidence only into the disposable memory ledger.
    let previous = json!({"id":"existing-payment","status":"verified-paid","provider":"external-bank",
        "externalPaymentRef":"receipt-fixture","amountMinor":300,"currency":"KRW","evidenceRefs":["evidence-fixture"]});
    {
        let mut g = state.production_collaboration.lock().unwrap();
        let item = g.projects.get_mut(project_id).unwrap();
        item["paymentRecords"] = json!([previous.clone()]);
        item["invoices"] =
            json!([{"id":"invoice-fixture","amountMinor":300,"currency":"KRW","status":"issued"}]);
    }
    let before = state.production_collaboration.lock().unwrap().projects[project_id].clone();
    let payload = json!({"mutationId":random_uuid_v4(), "invoiceId":"invoice-fixture",
        "paymentKey":"payment-key-fixture", "orderId":"order-fixture", "amount":300});
    let confirm_path = format!("/api/production/projects/{project_id}/integrations/toss/confirm");
    for actor in [ctx(None), ctx(Some("other-fixture"))] {
        let Err(e) = route(
            req(HttpMethod::Post, &confirm_path, payload.clone()),
            &actor,
        ) else {
            panic!("forbidden")
        };
        assert_eq!(e.status, 403);
    }
    let Err(e) = route(req(HttpMethod::Post, &confirm_path, payload), &owner) else {
        panic!("must be blocked")
    };
    assert_eq!(e.status, 503);
    assert_eq!(e.body["code"], "production_native_toss_unavailable");
    assert_eq!(outbound.0.load(Ordering::SeqCst), 0);
    {
        let g = state.production_collaboration.lock().unwrap();
        assert_eq!(g.projects[project_id], before);
        assert!(g.integration_receipts.is_empty());
    }
    let config = body_json(
        route(
            req(
                HttpMethod::Get,
                &format!("/api/production/projects/{project_id}/integrations/capabilities"),
                Value::Null,
            ),
            &owner,
        )
        .unwrap()
        .unwrap(),
    );
    assert_eq!(config["payments"]["mode"], "disabled");
    assert_eq!(config["payments"]["tossConfigured"], false);
    assert_eq!(
        config["payments"]["disabledReason"],
        "production_native_toss_unavailable"
    );
    let project = body_json(
        route(
            req(
                HttpMethod::Get,
                &format!("/api/production/projects/{project_id}"),
                Value::Null,
            ),
            &owner,
        )
        .unwrap()
        .unwrap(),
    );
    assert_eq!(project["aggregate"]["paymentRecords"], json!([previous]));
    assert_eq!(outbound.0.load(Ordering::SeqCst), 0);
}
