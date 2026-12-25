#![forbid(unsafe_code)]

use super::tests::{
    add_member, ctx_anon, ctx_cookie, req_with, resp_json, seed_user, seed_work, test_state,
};
use super::*;
use crate::crypto::{base64url_decode, base64url_encode, hmac_sha256};
use crate::http_types::HttpMethod;
use crate::routes::domain_store::Ledger;
use crate::security_middleware::session_cookie_name;
use serde_json::{json, Value};
use std::sync::Mutex;

#[test]
fn role_workspace_offline_receipt_live_ticket_ice_scoped_and_completion_plus_wal() {
    let state = test_state();
    let ledger = Mutex::new(CreatorStudioExtLedger::default());
    seed_user(
        &state,
        "owner-1",
        "김작가",
        Some(json!({
            "primaryRole": "line-art",
            "secondaryRoles": ["storyboard"],
            "specialties": ["inking"],
            "collaborationStatus": "available",
            "roleVisibility": true
        })),
    );
    seed_user(&state, "editor-1", "이편집", None);
    seed_work(&state, "work-x", "owner-1");
    add_member(&state, "work-x", "editor-1", "editor");

    // 1. Role workspace GET/PUT + batch + directory
    let rw0 = resp_json(
        &handle(
            &state,
            &ledger,
            &req_with(
                HttpMethod::Get,
                "/api/creator/role-workspaces/global",
                vec![],
                None,
            ),
            &ctx_cookie("owner-1"),
        )
        .unwrap()
        .unwrap(),
    );
    let mut rw_doc = rw0["document"].clone();
    rw_doc["visibility"]["roles"] = json!(true);
    rw_doc["visibility"]["specialties"] = json!(true);
    rw_doc["visibility"]["collaborationStatus"] = json!(true);
    rw_doc["customRoleLabel"] = json!("액션 선화");
    let rw1 = resp_json(
        &handle(
            &state,
            &ledger,
            &req_with(
                HttpMethod::Put,
                "/api/creator/role-workspaces/global",
                vec![],
                Some(json!({ "baseRevision": 0, "document": rw_doc })),
            ),
            &ctx_cookie("owner-1"),
        )
        .unwrap()
        .unwrap(),
    );
    assert_eq!(rw1["revision"], json!(1));
    let batch = resp_json(
        &handle(
            &state,
            &ledger,
            &req_with(
                HttpMethod::Post,
                "/api/creator/role-profiles/batch",
                vec![],
                Some(json!({ "userIds": ["owner-1", "editor-1"] })),
            ),
            &ctx_cookie("editor-1"),
        )
        .unwrap()
        .unwrap(),
    );
    assert_eq!(batch["items"].as_array().unwrap().len(), 1);
    let dir = resp_json(
        &handle(
            &state,
            &ledger,
            &req_with(
                HttpMethod::Get,
                "/api/creator/role-directory?role=line-art&specialty=inking&q=액션",
                vec![],
                None,
            ),
            &ctx_anon(),
        )
        .unwrap()
        .unwrap(),
    );
    assert_eq!(dir["total"], json!(1));

    // 2. Offline owner receipt: rejects missing cookie (401) and non-owner (403), succeeds for owner
    let cookie_hdr = format!("{}=tok", session_cookie_name(&state.config));
    assert_eq!(
        handle(
            &state,
            &ledger,
            &req_with(
                HttpMethod::Get,
                "/api/creator/works/work-x/team/document/offline-owner-receipt",
                vec![],
                None,
            ),
            &ctx_cookie("owner-1"),
        )
        .err()
        .unwrap()
        .status,
        401
    );
    assert_eq!(
        handle(
            &state,
            &ledger,
            &req_with(
                HttpMethod::Get,
                "/api/creator/works/work-x/team/document/offline-owner-receipt",
                vec![("cookie", &cookie_hdr)],
                None,
            ),
            &ctx_cookie("editor-1"),
        )
        .err()
        .unwrap()
        .status,
        403
    );
    let rcpt = resp_json(
        &handle(
            &state,
            &ledger,
            &req_with(
                HttpMethod::Get,
                "/api/creator/works/work-x/team/document/offline-owner-receipt",
                vec![("cookie", &cookie_hdr)],
                None,
            ),
            &ctx_cookie("owner-1"),
        )
        .unwrap()
        .unwrap(),
    );
    assert_eq!(rcpt["workId"], json!("work-x"));
    assert_eq!(rcpt["revision"], json!(3));

    // 3. Studio live auth ticket: HS256 JWT verified with auth_session_secret
    let ticket_res = resp_json(
        &handle(
            &state,
            &ledger,
            &req_with(
                HttpMethod::Post,
                "/api/creator/studio-live/auth-ticket",
                vec![],
                Some(json!({ "version": 1 })),
            ),
            &ctx_cookie("owner-1"),
        )
        .unwrap()
        .unwrap(),
    );
    let ticket = ticket_res["ticket"].as_str().unwrap();
    let parts: Vec<&str> = ticket.split('.').collect();
    assert_eq!(parts.len(), 3);
    let expected_sig = base64url_encode(&hmac_sha256(
        state.config.auth_session_secret.as_bytes(),
        format!("{}.{}", parts[0], parts[1]).as_bytes(),
    ));
    assert_eq!(parts[2], expected_sig);
    let claims: Value = serde_json::from_slice(&base64url_decode(parts[1]).unwrap()).unwrap();
    assert_eq!(claims["aud"], json!("toonstudio-studio-live"));
    assert_eq!(claims["sub"], json!("owner-1"));

    // 4. Voice & screen-share ICE policy: screen-share downgrades to STUN, voice issues TURN when within cap
    let ice_screen = collab_ops::build_ice_policy_with_env(
        "owner-1",
        "work-x",
        "screen-share",
        1_785_000_000_000,
        |k| match k {
            "STUDIO_VOICE_TURN_URLS" => Some("turn:turn.cloudflare.com:3478".into()),
            "STUDIO_VOICE_TURN_SHARED_SECRET" => Some("0123456789abcdef0123456789abcdef".into()),
            "STUDIO_VOICE_TURN_MONTHLY_USED_GB" => Some("100".into()),
            _ => None,
        },
    );
    assert_eq!(ice_screen["mode"], json!("stun"));
    assert_eq!(
        ice_screen["turnQuotaGuard"]["reason"],
        json!("turn-downgraded-heavy-media")
    );
    let ice_voice = collab_ops::build_ice_policy_with_env(
        "owner-1",
        "work-x",
        "voice",
        1_785_000_000_000,
        |k| match k {
            "STUDIO_VOICE_TURN_URLS" => Some("turn:turn.cloudflare.com:3478".into()),
            "STUDIO_VOICE_TURN_SHARED_SECRET" => Some("0123456789abcdef0123456789abcdef".into()),
            "STUDIO_VOICE_TURN_MONTHLY_USED_GB" => Some("100".into()),
            _ => None,
        },
    );
    assert_eq!(ice_voice["mode"], json!("turn"));
    assert!(ice_voice["iceServers"][1]["credential"].is_string());

    // 5. Scoped write register-target + grant + revoke
    let sw0 = resp_json(
        &handle(
            &state,
            &ledger,
            &req_with(
                HttpMethod::Get,
                "/api/creator/works/work-x/scoped-write",
                vec![],
                None,
            ),
            &ctx_cookie("owner-1"),
        )
        .unwrap()
        .unwrap(),
    );
    assert_eq!(sw0["policyVersion"], json!(0));
    let sw1 = resp_json(
        &handle(
            &state,
            &ledger,
            &req_with(
                HttpMethod::Post,
                "/api/creator/works/work-x/scoped-write",
                vec![],
                Some(json!({
                    "mutationId": "11111111-1111-4111-8111-111111111111",
                    "expectedPolicyVersion": 0,
                    "command": {
                        "type": "register-target",
                        "target": {
                            "id": "tgt-1",
                            "productionProjectId": "proj-1",
                            "taskId": "task-1",
                            "scope": { "kind": "project", "id": "proj-1", "ancestors": [] },
                            "pageId": "page-1",
                            "frameId": null,
                            "layerId": null,
                            "entities": [{ "kind": "element", "id": "el-1" }],
                            "source": {
                                "schemaVersion": 1, "workId": "work-x", "projectId": "proj-1",
                                "artifactId": "art-1", "reviewId": "rev-1", "revisionId": "r1",
                                "rootGraphHash": "0000000000000000000000000000000000000000000000000000000000000001"
                            }
                        }
                    }
                })),
            ),
            &ctx_cookie("owner-1"),
        )
        .unwrap()
        .unwrap(),
    );
    assert_eq!(sw1["policyVersion"], json!(1));
    assert_eq!(sw1["ownedEntities"][0]["targetId"], json!("tgt-1"));

    // 6. Review task completion read & complete
    let ws_init = json!({
        "schemaVersion": 3, "revision": 0, "scopeKey": "work:work-x",
        "title": "완성 프로젝트", "updatedAt": "2026-12-20T00:00:00.000Z",
        "hierarchy": [{ "id": "ep-1", "kind": "episode", "parentId": null, "title": "1화", "order": 0, "pageId": null }],
        "handoffs": [{
            "id": "ho-1", "hierarchyNodeId": "ep-1", "fromRole": "storyboard", "toRole": "lineart",
            "status": "ready", "scenePurpose": "", "emotionalBeat": "", "mustShow": [], "continuityNotes": [],
            "lockedFields": [], "acceptanceCriteria": ["선화 마감 확인"], "createdBy": "owner-1",
            "assignedTo": "editor-1", "updatedAt": "2026-12-20T00:00:00.000Z"
        }],
        "tasks": [{
            "id": "task-r1", "title": "1화 선화 검수", "owner": "이편집", "due": "2026-12-30",
            "progress": 50, "status": "doing", "stage": "lineart", "priority": "high", "role": "lineart",
            "hierarchyNodeId": "ep-1", "dependencyIds": [], "assigneeIds": [], "reviewerIds": [], "blockedReason": "",
            "reviewRef": {
                "handoffId": "ho-1", "commentId": "cmt-1",
                "subject": {
                    "schemaVersion": 1, "workId": "work-x", "projectId": "proj-1",
                    "artifactId": "art-1", "reviewId": "rev-1", "revisionId": "r1",
                    "rootGraphHash": "0000000000000000000000000000000000000000000000000000000000000001"
                }
            }
        }],
        "reviews": [], "roleAssignments": [], "versions": [], "slides": [], "members": [], "inviteToken": null
    });
    assert_eq!(
        handle(
            &state,
            &ledger,
            &req_with(
                HttpMethod::Put,
                "/api/creator/works/work-x/production",
                vec![],
                Some(json!({ "baseRevision": 0, "document": ws_init })),
            ),
            &ctx_cookie("owner-1"),
        )
        .unwrap()
        .unwrap()
        .status,
        200
    );
    let comp_read = resp_json(
        &handle(
            &state,
            &ledger,
            &req_with(
                HttpMethod::Get,
                "/api/creator/works/work-x/production-tasks/task-r1/review-completion",
                vec![],
                None,
            ),
            &ctx_cookie("editor-1"),
        )
        .unwrap()
        .unwrap(),
    );
    let digest = comp_read["proofDigest"].as_str().unwrap().to_string();
    let comp_done = resp_json(
        &handle(
            &state,
            &ledger,
            &req_with(
                HttpMethod::Post,
                "/api/creator/works/work-x/production-tasks/task-r1/review-completion",
                vec![],
                Some(json!({
                    "requestId": "req-comp-1",
                    "baseRevision": 1,
                    "proofDigest": digest,
                    "confirmedCriteria": ["선화 마감 확인"]
                })),
            ),
            &ctx_cookie("editor-1"),
        )
        .unwrap()
        .unwrap(),
    );
    assert_eq!(comp_done["baseRevision"], json!(2));
    assert_eq!(comp_done["evidence"]["current"], json!(true));

    // WAL snapshot roundtrip
    let snap = serde_json::to_value(&*ledger.lock().unwrap()).unwrap();
    let restored: CreatorStudioExtLedger = serde_json::from_value(snap).unwrap();
    assert!(restored.valid());
    assert_eq!(CreatorStudioExtLedger::NAME, "creator_studio_ext");
    assert_eq!(restored.production_workspaces["work-x"].revision, 2);
}
