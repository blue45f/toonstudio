#![forbid(unsafe_code)]

use super::*;
use crate::aes_gcm::VerifiedSession;
use crate::config::ServerConfig;
use crate::crypto::{format_iso8601_utc, unix_timestamp_ms};
use crate::http_types::{parse_request_target, HttpMethod, HttpRequest, ResponseBody};
use crate::routes::domain_store::Ledger;
use crate::security_middleware::{AuthSource, RequestContext};
use crate::storage::InMemoryStorage;
use bytes::Bytes;
use serde_json::{json, Value};
use std::sync::{Arc, Mutex};

fn test_state() -> CoreState {
    CoreState::with_storage(
        ServerConfig::from_env_map(|_| None).unwrap(),
        Arc::new(InMemoryStorage::new()),
        "in-memory",
    )
}

fn ctx_for(uid: Option<&str>) -> RequestContext {
    RequestContext {
        request_id: "req_spp_test".into(),
        auth_user: uid.map(|u| VerifiedSession {
            user_id: u.to_string(),
            session_version: 1,
            expires_at_ms: unix_timestamp_ms() + 3_600_000,
        }),
        auth_source: uid.map(|_| AuthSource::Cookie),
    }
}

fn build_req(method: HttpMethod, target: &str, body: Option<Value>) -> HttpRequest {
    let (path, normalized_lower_path, raw_query, query) = parse_request_target(target);
    HttpRequest {
        method,
        raw_target: target.into(),
        path,
        normalized_lower_path,
        raw_query,
        query,
        headers: vec![],
        body: body
            .map(|v| Bytes::from(serde_json::to_vec(&v).unwrap()))
            .unwrap_or_default(),
    }
}

fn resp_json(res: &HttpResponse) -> Value {
    let ResponseBody::Bytes(ref b) = res.body else {
        panic!("expected bytes body");
    };
    serde_json::from_slice(b).unwrap()
}

fn has_private_no_store(res: &HttpResponse) -> bool {
    res.headers.iter().any(|(k, v)| {
        k.eq_ignore_ascii_case("cache-control") && v == "private, no-store, max-age=0"
    })
}

fn empty_stage_doc(work_id: &str) -> Value {
    documents::empty_document(DocumentKind::StoryStagePipeline, work_id)
}

#[test]
fn matches_path_covers_all_16_routes_and_rejects_unknown() {
    for p in [
        "/api/studio/shared-projects",
        "/api/studio/projects/p1/story-structure-map",
        "/api/studio/projects/p1/scene-cards",
        "/api/studio/projects/p1/story-stage-pipeline",
        "/api/studio/projects/p1/candidate-decisions",
        "/api/studio/projects/p1/identity-anchor-bible",
        "/api/studio/projects/p1/access",
        "/api/studio/projects/p1/members",
        "/api/studio/projects/p1/members/u2",
        "/api/studio/projects/p1/members/respond",
    ] {
        assert!(matches_path(p), "must match {p}");
    }
    for bad in [
        "/api/studio/projects",
        "/api/studio/projects/p1/unknown",
        "/api/studio/projects//scene-cards",
        "/api/studio/space/access",
    ] {
        assert!(!matches_path(bad), "must reject {bad}");
    }
}

#[test]
fn crud_cas_conflict_and_all_five_document_kinds() {
    let state = test_state();
    let ledger = Mutex::new(StudioProjectPersistenceLedger::default());
    let owner = ctx_for(Some("owner-1"));

    // Unauthenticated rejected with 401
    let unauth = handle(
        &state,
        &ledger,
        &build_req(
            HttpMethod::Get,
            "/api/studio/projects/ProjA/scene-cards",
            None,
        ),
        &ctx_for(None),
    )
    .err()
    .expect("unauth");
    assert_eq!(unauth.status, 401);

    // Control char in projectId rejected with 400 invalid_project_id
    let bad_pid = handle(
        &state,
        &ledger,
        &build_req(
            HttpMethod::Get,
            "/api/studio/projects/bad%07id/scene-cards",
            None,
        ),
        &owner,
    )
    .err()
    .expect("bad pid");
    assert_eq!(bad_pid.status, 400);
    assert_eq!(bad_pid.body["code"], json!("invalid_project_id"));

    // Initial GET returns rev 0 empty document + Cache-Control header
    let initial = handle(
        &state,
        &ledger,
        &build_req(
            HttpMethod::Get,
            "/api/studio/projects/ProjA/scene-cards",
            None,
        ),
        &owner,
    )
    .unwrap()
    .unwrap();
    assert_eq!(initial.status, 200);
    assert!(has_private_no_store(&initial));
    let j = resp_json(&initial);
    assert_eq!(j["revision"], json!(0));
    assert_eq!(j["role"], json!("owner"));
    assert_eq!(j["document"]["cards"], json!([]));

    // Save scene-cards rev 0 -> rev 1
    let card_doc = json!({
        "version": 1,
        "cards": [{
            "id": "card-1",
            "templateId": null,
            "beatKey": null,
            "order": 0,
            "sceneNumber": 1,
            "title": "첫 장면",
            "guide": "도입",
            "goal": "목표",
            "conflict": "갈등",
            "turn": "전환",
            "characterIds": ["ch-1"],
            "locationId": null,
            "episodeId": null,
            "position": 0.25
        }]
    });
    let saved = handle(
        &state,
        &ledger,
        &build_req(
            HttpMethod::Put,
            "/api/studio/projects/ProjA/scene-cards",
            Some(json!({
                "expectedOwnerId": "owner-1",
                "baseRevision": 0,
                "document": card_doc
            })),
        ),
        &owner,
    )
    .unwrap()
    .unwrap();
    assert_eq!(saved.status, 200);
    assert_eq!(resp_json(&saved)["revision"], json!(1));

    // Stale CAS baseRevision 0 -> 409 project_document_revision_conflict with latest
    let conflict = handle(
        &state,
        &ledger,
        &build_req(
            HttpMethod::Put,
            "/api/studio/projects/ProjA/scene-cards",
            Some(json!({
                "expectedOwnerId": "owner-1",
                "baseRevision": 0,
                "document": { "version": 1, "cards": [] }
            })),
        ),
        &owner,
    )
    .err()
    .expect("conflict");
    assert_eq!(conflict.status, 409);
    assert_eq!(
        conflict.body["code"],
        json!("project_document_revision_conflict")
    );
    assert_eq!(conflict.body["latest"]["revision"], json!(1));

    // Save remaining 3 non-pipeline kinds
    let map_res = handle(
        &state,
        &ledger,
        &build_req(
            HttpMethod::Put,
            "/api/studio/projects/ProjA/story-structure-map",
            Some(json!({
                "expectedOwnerId": "owner-1",
                "baseRevision": 0,
                "document": {
                    "version": 1,
                    "nodes": [{
                        "id": "n1", "parentId": null, "kind": "work",
                        "title": "루트", "memo": "", "status": "draft",
                        "color": "slate", "x": 10, "y": 20, "collapsed": false
                    }],
                    "relations": []
                }
            })),
        ),
        &owner,
    )
    .unwrap()
    .unwrap();
    assert_eq!(resp_json(&map_res)["revision"], json!(1));

    let cand_res = handle(
        &state,
        &ledger,
        &build_req(
            HttpMethod::Put,
            "/api/studio/projects/ProjA/candidate-decisions",
            Some(json!({
                "expectedOwnerId": "owner-1",
                "baseRevision": 0,
                "document": {
                    "version": 1,
                    "groups": [{ "groupId": "g1", "decisions": { "c1": "adopt", "c2": "hold" } }]
                }
            })),
        ),
        &owner,
    )
    .unwrap()
    .unwrap();
    assert_eq!(resp_json(&cand_res)["revision"], json!(1));

    let anchor_res = handle(
        &state,
        &ledger,
        &build_req(
            HttpMethod::Put,
            "/api/studio/projects/ProjA/identity-anchor-bible",
            Some(json!({
                "expectedOwnerId": "owner-1",
                "baseRevision": 0,
                "document": {
                    "version": 1,
                    "anchors": [{
                        "characterId": "ch-1",
                        "name": "서아",
                        "handle": "@seoa",
                        "fixed": {
                            "hairStyle": "단발", "hairColor": "흑발", "eyes": "갈색",
                            "marks": [], "outfitCore": "코트",
                            "palette": [{ "part": "hair", "code": "#112233" }],
                            "build": "보통", "extra": [], "prohibitions": []
                        },
                        "outfitVersions": ["기본"]
                    }]
                }
            })),
        ),
        &owner,
    )
    .unwrap()
    .unwrap();
    assert_eq!(resp_json(&anchor_res)["revision"], json!(1));
}

#[test]
fn role_isolation_expired_guest_and_stage_pipeline_sanitizer() {
    let state = test_state();
    let ledger = Mutex::new(StudioProjectPersistenceLedger::default());
    let owner = ctx_for(Some("owner-1"));
    let editor = ctx_for(Some("editor-1"));
    let reviewer = ctx_for(Some("reviewer-1"));
    let guest = ctx_for(Some("guest-1"));

    // Self-invite rejected 400 project_member_owner
    let self_inv = handle(
        &state,
        &ledger,
        &build_req(
            HttpMethod::Put,
            "/api/studio/projects/p1/members/owner-1",
            Some(json!({ "role": "editor" })),
        ),
        &owner,
    )
    .err()
    .expect("self invite");
    assert_eq!(self_inv.status, 400);
    assert_eq!(self_inv.body["code"], json!("project_member_owner"));

    // Past expiry rejected 400 project_member_expiry
    let past_iso = format_iso8601_utc(unix_timestamp_ms().saturating_sub(60_000));
    let past_exp = handle(
        &state,
        &ledger,
        &build_req(
            HttpMethod::Put,
            "/api/studio/projects/p1/members/guest-1",
            Some(json!({ "role": "guest", "expiresAt": past_iso })),
        ),
        &owner,
    )
    .err()
    .expect("past expiry");
    assert_eq!(past_exp.status, 400);
    assert_eq!(past_exp.body["code"], json!("project_member_expiry"));

    // Invite editor + reviewer + future guest
    let future_iso = format_iso8601_utc(unix_timestamp_ms() + 3_600_000);
    for (uid, body) in [
        ("editor-1", json!({ "role": "editor" })),
        ("reviewer-1", json!({ "role": "reviewer" })),
        (
            "guest-1",
            json!({ "role": "guest", "expiresAt": future_iso }),
        ),
    ] {
        let r = handle(
            &state,
            &ledger,
            &build_req(
                HttpMethod::Put,
                &format!("/api/studio/projects/p1/members/{uid}"),
                Some(body),
            ),
            &owner,
        )
        .unwrap()
        .unwrap();
        assert_eq!(resp_json(&r)["status"], json!("pending"));
    }

    // Pending invite cannot read yet
    let pending_deny = handle(
        &state,
        &ledger,
        &build_req(
            HttpMethod::Get,
            "/api/studio/projects/p1/scene-cards?ownerId=owner-1",
            None,
        ),
        &editor,
    )
    .err()
    .expect("pending deny");
    assert_eq!(pending_deny.status, 403);

    // shared-projects lists pending invite for editor
    let shared = handle(
        &state,
        &ledger,
        &build_req(HttpMethod::Get, "/api/studio/shared-projects", None),
        &editor,
    )
    .unwrap()
    .unwrap();
    assert_eq!(resp_json(&shared).as_array().unwrap().len(), 1);

    // Accept invites
    for c in [&editor, &reviewer, &guest] {
        let acc = handle(
            &state,
            &ledger,
            &build_req(
                HttpMethod::Post,
                "/api/studio/projects/p1/members/respond",
                Some(json!({ "ownerId": "owner-1", "accept": true })),
            ),
            c,
        )
        .unwrap()
        .unwrap();
        assert_eq!(acc.status, 201);
        assert_eq!(resp_json(&acc)["status"], json!("active"));
    }

    // pipeline_work_mismatch check
    let mut bad_pipe = empty_stage_doc("wrong-work");
    bad_pipe["stages"]["keywords"]["status"] = json!("draft");
    bad_pipe["stages"]["keywords"]["text"] = json!("학원물");
    let mismatch = handle(
        &state,
        &ledger,
        &build_req(
            HttpMethod::Put,
            "/api/studio/projects/p1/story-stage-pipeline",
            Some(json!({ "expectedOwnerId": "owner-1", "baseRevision": 0, "document": bad_pipe })),
        ),
        &editor,
    )
    .err()
    .expect("mismatch");
    assert_eq!(mismatch.status, 400);
    assert_eq!(mismatch.body["code"], json!("pipeline_work_mismatch"));

    // Editor saves draft keywords (rev 0 -> 1)
    let mut pipe1 = empty_stage_doc("p1");
    pipe1["stages"]["keywords"]["status"] = json!("in-review");
    pipe1["stages"]["keywords"]["text"] = json!("판타지, 회귀");
    pipe1["stages"]["keywords"]["revision"] = json!(1);
    let saved1 = handle(
        &state,
        &ledger,
        &build_req(
            HttpMethod::Put,
            "/api/studio/projects/p1/story-stage-pipeline",
            Some(json!({ "expectedOwnerId": "owner-1", "baseRevision": 0, "document": pipe1 })),
        ),
        &editor,
    )
    .unwrap()
    .unwrap();
    assert_eq!(resp_json(&saved1)["revision"], json!(1));

    // Editor cannot approve own work
    let mut editor_approve = pipe1.clone();
    editor_approve["stages"]["keywords"]["status"] = json!("approved");
    editor_approve["stages"]["keywords"]["decisions"] = json!([{
        "kind": "approved", "decidedBy": "editor-1", "decidedAt": 1, "note": "셀프승인"
    }]);
    assert_eq!(
        handle(
            &state,
            &ledger,
            &build_req(
                HttpMethod::Put,
                "/api/studio/projects/p1/story-stage-pipeline",
                Some(json!({ "expectedOwnerId": "owner-1", "baseRevision": 1, "document": editor_approve })),
            ),
            &editor,
        )
        .err()
        .expect("editor cannot approve")
        .status,
        403
    );

    // Reviewer cannot edit text
    let mut rev_edit = pipe1.clone();
    rev_edit["stages"]["keywords"]["text"] = json!("변조된 본문");
    assert_eq!(
        handle(
            &state,
            &ledger,
            &build_req(
                HttpMethod::Put,
                "/api/studio/projects/p1/story-stage-pipeline",
                Some(
                    json!({ "expectedOwnerId": "owner-1", "baseRevision": 1, "document": rev_edit })
                ),
            ),
            &reviewer,
        )
        .err()
        .expect("reviewer cannot edit")
        .status,
        403
    );

    // Reviewer approves keywords -> server stamps decidedBy="reviewer-1" and decidedAt
    let mut rev_approve = pipe1.clone();
    rev_approve["stages"]["keywords"]["status"] = json!("approved");
    rev_approve["stages"]["keywords"]["decisions"] = json!([{
        "kind": "approved", "decidedBy": "spoofed-user", "decidedAt": 1, "note": "통과"
    }]);
    let approved = handle(
        &state,
        &ledger,
        &build_req(
            HttpMethod::Put,
            "/api/studio/projects/p1/story-stage-pipeline",
            Some(
                json!({ "expectedOwnerId": "owner-1", "baseRevision": 1, "document": rev_approve }),
            ),
        ),
        &reviewer,
    )
    .unwrap()
    .unwrap();
    let approved_j = resp_json(&approved);
    assert_eq!(approved_j["revision"], json!(2));
    assert_eq!(
        approved_j["document"]["stages"]["keywords"]["decisions"][0]["decidedBy"],
        json!("reviewer-1")
    );
    assert!(
        approved_j["document"]["stages"]["keywords"]["decisions"][0]["decidedAt"]
            .as_u64()
            .unwrap()
            > 1
    );

    // Force guest expiration in ledger -> access denied
    {
        let mut g = ledger.lock().unwrap();
        g.members
            .get_mut("owner-1")
            .unwrap()
            .get_mut("p1")
            .unwrap()
            .get_mut("guest-1")
            .unwrap()
            .expires_at = Some(past_iso);
    }
    let expired_access = handle(
        &state,
        &ledger,
        &build_req(
            HttpMethod::Get,
            "/api/studio/projects/p1/access?ownerId=owner-1",
            None,
        ),
        &guest,
    )
    .unwrap()
    .unwrap();
    assert_eq!(resp_json(&expired_access)["role"], Value::Null);
    assert_eq!(
        resp_json(&expired_access)["permissions"]["read"],
        json!(false)
    );

    // Revoke editor -> access removed
    let rev = handle(
        &state,
        &ledger,
        &build_req(
            HttpMethod::Delete,
            "/api/studio/projects/p1/members/editor-1",
            None,
        ),
        &owner,
    )
    .unwrap()
    .unwrap();
    assert_eq!(resp_json(&rev)["status"], json!("revoked"));

    // WAL snapshot roundtrip
    let snapshot = serde_json::to_value(&*ledger.lock().unwrap()).unwrap();
    let restored: StudioProjectPersistenceLedger = serde_json::from_value(snapshot).unwrap();
    assert!(restored.valid());
    assert_eq!(
        StudioProjectPersistenceLedger::NAME,
        "studio_project_persistence"
    );
    assert_eq!(
        restored
            .documents
            .get("story-stage-pipeline")
            .unwrap()
            .get("owner-1")
            .unwrap()
            .get("p1")
            .unwrap()
            .revision,
        2
    );
}
