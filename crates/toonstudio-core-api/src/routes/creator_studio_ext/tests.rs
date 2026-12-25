#![forbid(unsafe_code)]

use super::*;
use crate::aes_gcm::VerifiedSession;
use crate::config::ServerConfig;
use crate::crypto::{sha256_hex, unix_timestamp_ms};
use crate::http_types::{parse_request_target, HttpMethod, HttpRequest, ResponseBody};
use crate::routes::creator_studio_store::{TeamMemberRecord, WorkRecord};
use crate::security_middleware::{AuthSource, RequestContext};
use crate::storage::InMemoryStorage;
use crate::storage_types::UserRecord;
use bytes::Bytes;
use serde_json::{json, Value};
use std::collections::BTreeSet;
use std::sync::{Arc, Mutex};

pub(super) fn test_state() -> CoreState {
    CoreState::with_storage(
        ServerConfig::from_env_map(|_| None).unwrap(),
        Arc::new(InMemoryStorage::new()),
        "in-memory",
    )
}

pub(super) fn seed_user(state: &CoreState, uid: &str, name: &str, role_profile: Option<Value>) {
    state
        .storage
        .create_user(UserRecord {
            id: uid.to_string(),
            email: format!("{uid}@toonstudio.test"),
            name: Some(name.to_string()),
            image: None,
            avatar: "#1F4435".to_string(),
            role: "user".to_string(),
            password_hash: None,
            email_verified_at: Some("2026-12-20T00:00:00.000Z".into()),
            status: "active".to_string(),
            session_version: 2,
            linked_providers: BTreeSet::new(),
            created_at: "2026-12-20T00:00:00.000Z".into(),
            bio: None,
            creator_role_profile: role_profile,
            region_settings: None,
            deleted_at: None,
        })
        .unwrap();
}

pub(super) fn seed_work(state: &CoreState, work_id: &str, owner_id: &str) {
    let mut g = state.creator_studio.inner.write().unwrap();
    g.works.insert(
        work_id.to_string(),
        WorkRecord {
            id: work_id.to_string(),
            author_id: owner_id.to_string(),
            series_id: None,
            title: "테스트 웹툰".into(),
            synopsis: "줄거리".into(),
            format: "scroll".into(),
            status: "draft".into(),
            visibility: "private".into(),
            tags: vec![],
            content: json!({
                "cover": "https://cdn.example/cover.png",
                "pages": [
                    { "id": "page-1", "source": "https://cdn.example/p1.png" },
                    { "id": "page-2", "source": "https://cdn.example/p2.png" }
                ]
            }),
            likes: BTreeSet::new(),
            bookmarks: BTreeSet::new(),
            current_revision: 3,
            scheduled_publish_at: None,
            created_at: "2026-12-20T00:00:00.000Z".into(),
            updated_at: "2026-12-20T00:00:00.000Z".into(),
        },
    );
}

pub(super) fn add_member(state: &CoreState, work_id: &str, uid: &str, role: &str) {
    let mut g = state.creator_studio.inner.write().unwrap();
    g.team_members
        .entry(work_id.to_string())
        .or_default()
        .push(TeamMemberRecord {
            work_id: work_id.to_string(),
            user_id: uid.to_string(),
            role: role.to_string(),
            status: "accepted".to_string(),
            invited_by: "owner-1".to_string(),
            invited_at: "2026-12-20T00:00:00.000Z".into(),
            responded_at: Some("2026-12-20T00:00:00.000Z".into()),
        });
}

pub(super) fn ctx_cookie(uid: &str) -> RequestContext {
    RequestContext {
        request_id: "req_ext_test".into(),
        auth_user: Some(VerifiedSession {
            user_id: uid.to_string(),
            session_version: 2,
            expires_at_ms: unix_timestamp_ms() + 3_600_000,
        }),
        auth_source: Some(AuthSource::Cookie),
    }
}

pub(super) fn ctx_anon() -> RequestContext {
    RequestContext {
        request_id: "req_ext_anon".into(),
        auth_user: None,
        auth_source: None,
    }
}

pub(super) fn req_with(
    method: HttpMethod,
    target: &str,
    headers: Vec<(&str, &str)>,
    body: Option<Value>,
) -> HttpRequest {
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
        body: body
            .map(|v| Bytes::from(serde_json::to_vec(&v).unwrap()))
            .unwrap_or_default(),
    }
}

pub(super) fn resp_json(res: &HttpResponse) -> Value {
    let ResponseBody::Bytes(ref b) = res.body else {
        panic!("expected bytes body");
    };
    serde_json::from_slice(b).unwrap()
}

#[test]
fn matches_path_recognizes_all_31_endpoint_patterns() {
    for p in [
        "/api/creator/works/w1/production",
        "/api/creator/studio/personal-kit",
        "/api/creator/works/w1/review-links",
        "/api/creator/works/w1/review-links/l1/revoke",
        "/api/creator/review/AbCdEf0123456789AbCdEf0123456789",
        "/api/creator/review/AbCdEf0123456789AbCdEf0123456789/feedback",
        "/api/creator/works/w1/team/comments",
        "/api/creator/works/w1/team/comments/read",
        "/api/creator/works/w1/team/comments/t1",
        "/api/creator/works/w1/team/comments/t1/replies",
        "/api/creator/works/w1/team/comments/t1/resolve",
        "/api/creator/works/w1/team/comments/t1/reopen",
        "/api/creator/works/w1/team/comments/t1/reanchor",
        "/api/creator/works/w1/team/comments/t1/visibility",
        "/api/creator/works/w1/team/comments/t1/read",
        "/api/creator/role-workspaces/global",
        "/api/creator/role-profiles/batch",
        "/api/creator/role-directory",
        "/api/creator/works/w1/team/document/offline-owner-receipt",
        "/api/creator/studio-live/auth-ticket",
        "/api/creator/works/w1/screen-share/ice",
        "/api/creator/works/w1/voice/ice",
        "/api/creator/works/w1/scoped-write",
        "/api/creator/works/w1/production-tasks/task-1/review-completion",
    ] {
        assert!(matches_path(&p.to_ascii_lowercase()), "must match {p}");
    }
    assert!(!matches_path("/api/creator/works/w1/team"));
    assert!(!matches_path("/api/creator/works/w1/team/document"));
    assert!(!matches_path("/api/creator/dashboard"));
}

#[test]
fn production_workspace_personal_kit_and_sha256_review_links() {
    let state = test_state();
    let ledger = Mutex::new(CreatorStudioExtLedger::default());
    seed_user(&state, "owner-1", "오너", None);
    seed_user(&state, "viewer-1", "열람자", None);
    seed_work(&state, "work-1", "owner-1");
    add_member(&state, "work-1", "viewer-1", "viewer");

    assert_eq!(
        handle(
            &state,
            &ledger,
            &req_with(
                HttpMethod::Get,
                "/api/creator/works/work-1/production",
                vec![],
                None
            ),
            &ctx_anon(),
        )
        .err()
        .unwrap()
        .status,
        403
    );
    assert_eq!(
        handle(
            &state,
            &ledger,
            &req_with(
                HttpMethod::Get,
                "/api/creator/works/nope/production",
                vec![],
                None
            ),
            &ctx_cookie("owner-1"),
        )
        .err()
        .unwrap()
        .status,
        404
    );

    let ws0 = resp_json(
        &handle(
            &state,
            &ledger,
            &req_with(
                HttpMethod::Get,
                "/api/creator/works/work-1/production",
                vec![],
                None,
            ),
            &ctx_cookie("owner-1"),
        )
        .unwrap()
        .unwrap(),
    );
    assert_eq!(ws0["revision"], json!(0));
    let mut doc = ws0["document"].clone();
    doc["title"] = json!("업데이트된 프로젝트");
    let ws1 = resp_json(
        &handle(
            &state,
            &ledger,
            &req_with(
                HttpMethod::Put,
                "/api/creator/works/work-1/production",
                vec![],
                Some(json!({ "baseRevision": 0, "document": doc })),
            ),
            &ctx_cookie("owner-1"),
        )
        .unwrap()
        .unwrap(),
    );
    assert_eq!(ws1["revision"], json!(1));
    assert_eq!(
        handle(
            &state,
            &ledger,
            &req_with(
                HttpMethod::Put,
                "/api/creator/works/work-1/production",
                vec![],
                Some(json!({ "baseRevision": 0, "document": ws1["document"] })),
            ),
            &ctx_cookie("owner-1"),
        )
        .err()
        .unwrap()
        .status,
        409
    );

    let kit0 = resp_json(
        &handle(
            &state,
            &ledger,
            &req_with(
                HttpMethod::Get,
                "/api/creator/studio/personal-kit",
                vec![],
                None,
            ),
            &ctx_cookie("owner-1"),
        )
        .unwrap()
        .unwrap(),
    );
    let mut bad_kit = kit0["document"].clone();
    bad_kit["quickAccess"] = json!({ "myApiKey": "forbidden" });
    assert_eq!(
        handle(
            &state,
            &ledger,
            &req_with(
                HttpMethod::Put,
                "/api/creator/studio/personal-kit",
                vec![],
                Some(json!({ "baseRevision": 0, "document": bad_kit })),
            ),
            &ctx_cookie("owner-1"),
        )
        .err()
        .unwrap()
        .status,
        400
    );
    let kit1 = resp_json(
        &handle(
            &state,
            &ledger,
            &req_with(
                HttpMethod::Put,
                "/api/creator/studio/personal-kit",
                vec![],
                Some(json!({ "baseRevision": 0, "document": kit0["document"] })),
            ),
            &ctx_cookie("owner-1"),
        )
        .unwrap()
        .unwrap(),
    );
    assert_eq!(kit1["revision"], json!(1));

    let created = resp_json(
        &handle(
            &state,
            &ledger,
            &req_with(
                HttpMethod::Post,
                "/api/creator/works/work-1/review-links",
                vec![],
                Some(json!({
                    "role": "commenter",
                    "pageIds": ["page-1"],
                    "watermark": false,
                    "allowDownload": true,
                    "expiresInHours": 24
                })),
            ),
            &ctx_cookie("owner-1"),
        )
        .unwrap()
        .unwrap(),
    );
    let raw_token = created["token"].as_str().unwrap().to_string();
    let link_id = created["id"].as_str().unwrap().to_string();
    let ledger_json = serde_json::to_string(&*ledger.lock().unwrap()).unwrap();
    assert!(
        !ledger_json.contains(&raw_token),
        "plaintext token must NEVER be stored"
    );
    assert!(ledger_json.contains(&sha256_hex(raw_token.as_bytes())));

    let ext = resp_json(
        &handle(
            &state,
            &ledger,
            &req_with(
                HttpMethod::Get,
                &format!("/api/creator/review/{raw_token}"),
                vec![],
                None,
            ),
            &ctx_anon(),
        )
        .unwrap()
        .unwrap(),
    );
    assert_eq!(ext["work"]["pages"].as_array().unwrap().len(), 1);
    assert_eq!(ext["feedback"], json!([]));

    let fb = resp_json(
        &handle(
            &state,
            &ledger,
            &req_with(
                HttpMethod::Post,
                &format!("/api/creator/review/{raw_token}/feedback"),
                vec![],
                Some(json!({
                    "kind": "comment",
                    "reviewerName": "외부PD",
                    "anchor": { "pageId": "page-1", "x": 0.4, "y": 0.5 },
                    "body": "선 두께를 살짝 키워주세요."
                })),
            ),
            &ctx_anon(),
        )
        .unwrap()
        .unwrap(),
    );
    assert_eq!(fb["reviewerName"], json!("(미인증) 외부PD"));

    let revoked = resp_json(
        &handle(
            &state,
            &ledger,
            &req_with(
                HttpMethod::Post,
                &format!("/api/creator/works/work-1/review-links/{link_id}/revoke"),
                vec![],
                None,
            ),
            &ctx_cookie("owner-1"),
        )
        .unwrap()
        .unwrap(),
    );
    assert!(revoked["revokedAt"].is_string());
    assert_eq!(
        handle(
            &state,
            &ledger,
            &req_with(
                HttpMethod::Get,
                &format!("/api/creator/review/{raw_token}"),
                vec![],
                None
            ),
            &ctx_anon(),
        )
        .err()
        .unwrap()
        .status,
        410
    );
}

#[test]
fn team_comments_visibility_idempotency_reanchor_and_reads() {
    let state = test_state();
    let ledger = Mutex::new(CreatorStudioExtLedger::default());
    seed_user(&state, "owner-1", "메인작가", None);
    seed_user(&state, "commenter-1", "외부검수", None);
    seed_work(&state, "work-c1", "owner-1");
    add_member(&state, "work-c1", "commenter-1", "commenter");

    let t_int = resp_json(
        &handle(
            &state,
            &ledger,
            &req_with(
                HttpMethod::Post,
                "/api/creator/works/work-c1/team/comments",
                vec![("idempotency-key", "mut-create-1")],
                Some(json!({
                    "anchor": { "type": "page", "pageId": "page-1" },
                    "body": "내부 검토 메모",
                    "visibility": "internal"
                })),
            ),
            &ctx_cookie("owner-1"),
        )
        .unwrap()
        .unwrap(),
    );
    let tid = t_int["id"].as_str().unwrap().to_string();
    let seq1 = t_int["latestActivitySequence"]
        .as_str()
        .unwrap()
        .to_string();

    let replay = resp_json(
        &handle(
            &state,
            &ledger,
            &req_with(
                HttpMethod::Post,
                "/api/creator/works/work-c1/team/comments",
                vec![("idempotency-key", "mut-create-1")],
                Some(json!({
                    "anchor": { "type": "page", "pageId": "page-1" },
                    "body": "내부 검토 메모",
                    "visibility": "internal"
                })),
            ),
            &ctx_cookie("owner-1"),
        )
        .unwrap()
        .unwrap(),
    );
    assert_eq!(replay["id"], json!(tid));
    assert_eq!(
        handle(
            &state,
            &ledger,
            &req_with(
                HttpMethod::Post,
                "/api/creator/works/work-c1/team/comments",
                vec![("idempotency-key", "mut-create-1")],
                Some(json!({
                    "anchor": { "type": "page", "pageId": "page-1" },
                    "body": "다른 내용",
                    "visibility": "internal"
                })),
            ),
            &ctx_cookie("owner-1"),
        )
        .err()
        .unwrap()
        .status,
        409
    );

    assert_eq!(
        handle(
            &state,
            &ledger,
            &req_with(
                HttpMethod::Get,
                &format!("/api/creator/works/work-c1/team/comments/{tid}"),
                vec![],
                None
            ),
            &ctx_cookie("commenter-1"),
        )
        .err()
        .unwrap()
        .status,
        404
    );

    let vis_res = resp_json(
        &handle(
            &state,
            &ledger,
            &req_with(
                HttpMethod::Post,
                &format!("/api/creator/works/work-c1/team/comments/{tid}/visibility"),
                vec![("idempotency-key", "mut-vis-1")],
                Some(json!({ "visibility": "external", "expectedActivitySequence": seq1 })),
            ),
            &ctx_cookie("owner-1"),
        )
        .unwrap()
        .unwrap(),
    );
    let seq2 = vis_res["latestActivitySequence"]
        .as_str()
        .unwrap()
        .to_string();

    let rep = resp_json(
        &handle(
            &state,
            &ledger,
            &req_with(
                HttpMethod::Post,
                &format!("/api/creator/works/work-c1/team/comments/{tid}/replies"),
                vec![],
                Some(json!({ "body": "확인했습니다!" })),
            ),
            &ctx_cookie("commenter-1"),
        )
        .unwrap()
        .unwrap(),
    );
    let seq3 = rep["latestActivitySequence"].as_str().unwrap().to_string();
    assert_ne!(seq2, seq3);

    assert_eq!(
        handle(
            &state,
            &ledger,
            &req_with(
                HttpMethod::Post,
                &format!("/api/creator/works/work-c1/team/comments/{tid}/reanchor"),
                vec![("idempotency-key", "mut-reanchor-stale")],
                Some(json!({
                    "anchor": { "type": "point", "pageId": "page-1", "x": 0.2, "y": 0.3 },
                    "expectedActivitySequence": seq2
                })),
            ),
            &ctx_cookie("owner-1"),
        )
        .err()
        .unwrap()
        .status,
        409
    );
    let reanchored = resp_json(
        &handle(
            &state,
            &ledger,
            &req_with(
                HttpMethod::Post,
                &format!("/api/creator/works/work-c1/team/comments/{tid}/reanchor"),
                vec![("idempotency-key", "mut-reanchor-ok")],
                Some(json!({
                    "anchor": { "type": "point", "pageId": "page-1", "x": 0.2, "y": 0.3 },
                    "expectedActivitySequence": seq3
                })),
            ),
            &ctx_cookie("owner-1"),
        )
        .unwrap()
        .unwrap(),
    );
    assert_eq!(reanchored["anchor"]["type"], json!("point"));

    assert_eq!(
        resp_json(
            &handle(
                &state,
                &ledger,
                &req_with(
                    HttpMethod::Post,
                    &format!("/api/creator/works/work-c1/team/comments/{tid}/resolve"),
                    vec![],
                    None
                ),
                &ctx_cookie("owner-1"),
            )
            .unwrap()
            .unwrap()
        )["status"],
        json!("resolved")
    );
    assert_eq!(
        handle(
            &state,
            &ledger,
            &req_with(
                HttpMethod::Post,
                &format!("/api/creator/works/work-c1/team/comments/{tid}/replies"),
                vec![],
                Some(json!({ "body": "해결됨" })),
            ),
            &ctx_cookie("owner-1"),
        )
        .err()
        .unwrap()
        .status,
        409
    );
    assert_eq!(
        resp_json(
            &handle(
                &state,
                &ledger,
                &req_with(
                    HttpMethod::Post,
                    &format!("/api/creator/works/work-c1/team/comments/{tid}/reopen"),
                    vec![],
                    None
                ),
                &ctx_cookie("owner-1"),
            )
            .unwrap()
            .unwrap()
        )["status"],
        json!("open")
    );
    assert_eq!(
        resp_json(
            &handle(
                &state,
                &ledger,
                &req_with(
                    HttpMethod::Post,
                    &format!("/api/creator/works/work-c1/team/comments/{tid}/read"),
                    vec![],
                    None
                ),
                &ctx_cookie("commenter-1"),
            )
            .unwrap()
            .unwrap()
        )["threadId"],
        json!(tid)
    );
    assert_eq!(
        resp_json(
            &handle(
                &state,
                &ledger,
                &req_with(
                    HttpMethod::Post,
                    "/api/creator/works/work-c1/team/comments/read",
                    vec![],
                    None
                ),
                &ctx_cookie("commenter-1"),
            )
            .unwrap()
            .unwrap()
        )["readCount"],
        json!(1)
    );
}
