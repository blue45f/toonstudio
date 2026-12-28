#![forbid(unsafe_code)]
//! `capture_scoped_write` 순수 평가기 및 SQL 위생 단위 테스트.
//! (`studio-review-capture-purpose.test.ts` · `studio-scoped-write-purpose.test.ts` ·
//! `studio-scoped-write-store.test.ts` 핵심 케이스 대칭 검증)

use super::*;
use crate::pg_rw::studio_project_graph::{
    assert_lock_free_read_sql, assert_naive_utc_join_safe, assert_no_runtime_ddl,
    assert_sequential_placeholders,
};

const NOW_ISO: &str = "2026-10-29T06:00:00.000Z";
const START_ISO: &str = "2026-10-29T00:00:00.000Z";
const END_ISO: &str = "2026-10-30T00:00:00.000Z";

fn now_ms() -> i64 {
    parse_iso8601_offset_ms(NOW_ISO).unwrap()
}

fn cut_scope() -> Value {
    json!({
        "kind": "cut",
        "id": "production-cut",
        "ancestors": [
            { "kind": "project", "id": "production" },
            { "kind": "episode", "id": "episode" }
        ]
    })
}

fn valid_context() -> Value {
    json!({
        "version": 1,
        "policyVersion": 1,
        "grantIds": ["grant"],
        "creations": [],
        "restorations": []
    })
}

fn valid_target(id: &str, revoked_at: Option<&str>) -> Value {
    json!({
        "definition": {
            "id": id,
            "productionProjectId": "production",
            "taskId": "task",
            "scope": cut_scope(),
            "pageId": "page",
            "frameId": "frame",
            "layerId": null,
            "entities": [{ "kind": "stroke", "id": "own" }],
            "source": {
                "schemaVersion": 1,
                "workId": "work",
                "projectId": "graph/project@one",
                "artifactId": "artifact",
                "reviewId": "review",
                "revisionId": "revision",
                "rootGraphHash": "a".repeat(64)
            }
        },
        "sourceServerRevision": 3,
        "captureSequence": 7,
        "createdBy": "owner",
        "createdAt": NOW_ISO,
        "revokedAt": revoked_at,
    })
}

fn valid_grant(id: &str, target_ids: &[&str], revoked_at: Option<&str>, ends_at: Option<&str>) -> Value {
    json!({
        "id": id,
        "actorUserId": "actor",
        "assignmentId": "role",
        "taskId": "task",
        "productionProjectId": "production",
        "targetIds": target_ids,
        "startsAt": START_ISO,
        "endsAt": ends_at,
        "createdBy": "owner",
        "createdAt": NOW_ISO,
        "revokedAt": revoked_at,
    })
}

fn valid_aggregate(model_version: i64, task_status: &str, account_uid: Option<&str>, role_status: &str) -> Value {
    json!({
        "modelVersion": model_version,
        "projectId": "production",
        "workId": "work",
        "revision": 4,
        "parties": [
            { "id": "owner-party", "accountUserId": "owner", "status": "active" },
            { "id": "actor-party", "accountUserId": account_uid, "status": "active" }
        ],
        "assignments": [
            {
                "id": "role",
                "projectId": "production",
                "partyId": "actor-party",
                "scope": cut_scope(),
                "startsAt": START_ISO,
                "endsAt": END_ISO,
                "status": role_status
            }
        ],
        "tasks": [
            {
                "id": "task",
                "projectId": "production",
                "scope": cut_scope(),
                "status": task_status,
                "assignmentIds": ["role"]
            }
        ]
    })
}

fn base_policy_and_projects(role_pipeline: Option<Value>) -> (StoredScopedPolicy, BTreeMap<String, ProductionAggregate>) {
    let targets = json!([valid_target("target", None)]);
    let grants = json!([valid_grant("grant", &["target"], None, Some(END_ISO))]);
    let ownership = json!({ "stroke:own": "target" });
    let policy = parse_stored_policy(1, &targets, &grants, &ownership, role_pipeline.as_ref()).unwrap();
    let agg = parse_production_aggregate("production", "work", 4, &valid_aggregate(2, "in-progress", Some("actor"), "active")).unwrap();
    let mut projects = BTreeMap::new();
    projects.insert("production".into(), agg);
    (policy, projects)
}

fn enabled_pipeline(active_stage: &str, frozen: &[&str], approved_at: Option<&str>) -> Value {
    let stage_ids = [
        "story-script", "storyboard-conte", "bg3d-spatial", "line-art-ink",
        "flat-color-mask", "shading-fx-post", "lettering-sfx", "pd-editorial-review",
    ];
    let stage_tasks: Vec<Value> = stage_ids
        .iter()
        .enumerate()
        .map(|(i, s)| json!({ "stageId": s, "taskId": if i == 0 { "task".into() } else { format!("task-{i}") } }))
        .collect();
    json!({
        "version": 1,
        "enabled": true,
        "productionProjectId": "production",
        "roleBindings": [{ "roleId": "story", "assignmentId": "role" }],
        "groupMappings": [{ "groupId": "story-notes", "targetIds": ["target"] }],
        "stageTasks": stage_tasks,
        "activeStageId": active_stage,
        "frozenStageIds": frozen,
        "approvedAt": approved_at,
        "history": []
    })
}

#[test]
fn enforces_scoped_write_sql_hygiene() {
    for (sql, n) in [
        (SELECT_POLICY_TABLE_AVAILABLE_SQL, 0),
        (SELECT_SCOPED_POLICY_RO_SQL, 1),
        (SELECT_CLOCK_MS_SQL, 0),
        (SELECT_BOOTSTRAP_RECEIPT_SQL, 3),
    ] {
        assert_no_runtime_ddl(sql);
        assert_lock_free_read_sql(sql);
        assert_naive_utc_join_safe(sql);
        assert_sequential_placeholders(sql, n);
    }
    for (sql, n) in [
        (LOCK_SCOPED_WORK_SQL, 1),
        (LOCK_COLLAB_MEMBERSHIP_SHARE_SQL, 2),
        (LOCK_DRAFT_ROOM_SHARE_SQL, 1),
        (LOCK_ACTOR_STATUS_SHARE_SQL, 1),
        (LOCK_SCOPED_POLICY_UPDATE_SQL, 1),
        (LOCK_PRODUCTION_PROJECT_SHARE_SQL, 2),
        (SELECT_PROJECT_WORK_LOCK_SQL, 1),
        (INSERT_BOOTSTRAP_PROJECT_SQL, 3),
        (INSERT_BOOTSTRAP_ARTIFACT_SQL, 6),
        (INSERT_BOOTSTRAP_REVISION_SQL, 6),
        (INSERT_BOOTSTRAP_RECEIPT_SQL, 6),
        (TOUCH_BOOTSTRAP_PROJECT_SQL, 1),
    ] {
        assert_no_runtime_ddl(sql);
        assert_naive_utc_join_safe(sql);
        assert_sequential_placeholders(sql, n);
    }
    assert!(LOCK_DRAFT_ROOM_SHARE_SQL.contains("creator_draft_collaboration_room"));
    assert!(!LOCK_DRAFT_ROOM_SHARE_SQL.contains("creator_draft_collaboration_rooms"));
}

#[test]
fn valid_grant_and_model_v1_migration_authorize_capture_purpose() {
    let (policy, projects) = base_policy_and_projects(None);
    let ctx = valid_context();
    assert!(evaluate_capture_purpose("actor", false, Some(&ctx), &policy, &projects, now_ms(), None).is_ok());

    // modelVersion 1 aggregate normalizes to 2 cleanly, matching migrateProductionProjectAggregate.
    let agg_v1 = parse_production_aggregate("production", "work", 4, &valid_aggregate(1, "in-progress", Some("actor"), "active")).unwrap();
    let mut projects_v1 = BTreeMap::new();
    projects_v1.insert("production".into(), agg_v1);
    assert!(evaluate_capture_purpose("actor", false, Some(&ctx), &policy, &projects_v1, now_ms(), None).is_ok());

    // Non-matching revision / workId / modelVersion fail closed.
    assert!(parse_production_aggregate("production", "other-work", 4, &valid_aggregate(2, "in-progress", Some("actor"), "active")).is_none());
    assert!(parse_production_aggregate("production", "work", 5, &valid_aggregate(2, "in-progress", Some("actor"), "active")).is_none());
    assert!(parse_production_aggregate("production", "work", 4, &valid_aggregate(3, "in-progress", Some("actor"), "active")).is_none());
}

#[test]
fn rejects_revoked_expired_stale_policy_and_reassigned_party() {
    let ctx = valid_context();
    let (_, projects) = base_policy_and_projects(None);

    // Revoked grant or revoked target.
    let revoked_grant = parse_stored_policy(
        1, &json!([valid_target("target", None)]), &json!([valid_grant("grant", &["target"], Some(NOW_ISO), Some(END_ISO))]), &json!({}), None,
    ).unwrap();
    assert!(matches!(evaluate_capture_purpose("actor", false, Some(&ctx), &revoked_grant, &projects, now_ms(), None), Err(PgRwError::Forbidden(_))));

    let revoked_target = parse_stored_policy(
        1, &json!([valid_target("target", Some(NOW_ISO))]), &json!([valid_grant("grant", &["target"], None, Some(END_ISO))]), &json!({}), None,
    ).unwrap();
    assert!(matches!(evaluate_capture_purpose("actor", false, Some(&ctx), &revoked_target, &projects, now_ms(), None), Err(PgRwError::Forbidden(_))));

    // Boundary expiration: endsAt == now is expired.
    let end_ms = parse_iso8601_offset_ms(END_ISO).unwrap();
    let (policy, _) = base_policy_and_projects(None);
    assert!(matches!(evaluate_capture_purpose("actor", false, Some(&ctx), &policy, &projects, end_ms, None), Err(PgRwError::Forbidden(_))));
    assert!(matches!(evaluate_capture_purpose("actor", false, Some(&ctx), &policy, &projects, now_ms(), Some(now_ms())), Err(PgRwError::Forbidden(_))));

    // Stale policyVersion returns 409 studio_scoped_policy_changed with current policyVersion.
    let stale_ctx = json!({ "version": 1, "policyVersion": 2, "grantIds": ["grant"], "creations": [], "restorations": [] });
    let err = evaluate_capture_purpose("actor", false, Some(&stale_ctx), &policy, &projects, now_ms(), None).unwrap_err();
    match err {
        PgRwError::Conflict { code, details, .. } => {
            assert_eq!(code.as_deref(), Some("studio_scoped_policy_changed"));
            assert_eq!(details.unwrap()["policyVersion"], json!(1));
        }
        other => panic!("expected Conflict, got {other:?}"),
    }

    // Wrong actor, null/changed party accountUserId, paused role, terminal task, duplicate assignment.
    assert!(matches!(evaluate_capture_purpose("other", false, Some(&ctx), &policy, &projects, now_ms(), None), Err(PgRwError::Forbidden(_))));
    for bad_agg in [
        valid_aggregate(2, "in-progress", None, "active"),
        valid_aggregate(2, "in-progress", Some("different-user"), "active"),
        valid_aggregate(2, "in-progress", Some("actor"), "paused"),
        valid_aggregate(2, "done", Some("actor"), "active"),
        valid_aggregate(2, "approved", Some("actor"), "active"),
    ] {
        let agg = parse_production_aggregate("production", "work", 4, &bad_agg).unwrap();
        let mut p = BTreeMap::new();
        p.insert("production".into(), agg);
        assert!(matches!(evaluate_capture_purpose("actor", false, Some(&ctx), &policy, &p, now_ms(), None), Err(PgRwError::Forbidden(_))));
    }
    let mut dup_agg = valid_aggregate(2, "in-progress", Some("actor"), "active");
    let first_role = dup_agg["assignments"][0].clone();
    dup_agg["assignments"].as_array_mut().unwrap().push(first_role);
    let mut dup_p = BTreeMap::new();
    dup_p.insert("production".into(), parse_production_aggregate("production", "work", 4, &dup_agg).unwrap());
    assert!(matches!(evaluate_capture_purpose("actor", false, Some(&ctx), &policy, &dup_p, now_ms(), None), Err(PgRwError::Forbidden(_))));
}

#[test]
fn rejects_malformed_context_non_empty_creations_and_wrong_purpose_or_target() {
    let (policy, projects) = base_policy_and_projects(None);
    for bad in [
        json!({}),
        json!({ "grantId": "g1" }),
        json!({ "version": 2, "policyVersion": 1, "grantIds": ["grant"], "creations": [], "restorations": [] }),
        json!({ "version": 1, "policyVersion": 0, "grantIds": ["grant"], "creations": [], "restorations": [] }),
        json!({ "version": 1, "policyVersion": 1, "grantIds": [], "creations": [], "restorations": [] }),
        json!({ "version": 1, "policyVersion": 1, "grantIds": ["grant", "grant"], "creations": [], "restorations": [] }),
        json!({ "version": 1, "policyVersion": 1, "grantIds": ["grant"], "creations": [], "restorations": [], "extra": 1 }),
        json!({ "version": 1, "policyVersion": 1, "grantIds": ["bad id"], "creations": [], "restorations": [] }),
        json!({ "version": 1, "policyVersion": 1, "grantIds": ["grant"], "creations": [{ "kind": "stroke", "id": "s1", "targetId": "target" }], "restorations": [] }),
    ] {
        if let Some(parsed) = parse_write_context(&bad) {
            assert!(parsed.has_creations || parsed.has_restorations);
            assert!(evaluate_capture_purpose("actor", false, Some(&bad), &policy, &projects, now_ms(), None).is_err());
        } else {
            assert!(evaluate_capture_purpose("actor", false, Some(&bad), &policy, &projects, now_ms(), None).is_err());
        }
    }
    // Non-participant with no writeContext is rejected.
    assert!(evaluate_capture_purpose("actor", false, None, &policy, &projects, now_ms(), None).is_err());

    // Mismatched targetId in grant / unknown grantId / scope out of task scope.
    let bad_target_grant = parse_stored_policy(
        1, &json!([valid_target("target", None)]), &json!([valid_grant("grant", &["other-target"], None, Some(END_ISO))]), &json!({}), None,
    ).unwrap();
    assert!(evaluate_capture_purpose("actor", false, Some(&valid_context()), &bad_target_grant, &projects, now_ms(), None).is_err());

    let mut wrong_scope_agg = valid_aggregate(2, "in-progress", Some("actor"), "active");
    wrong_scope_agg["tasks"][0]["scope"] = json!({
        "kind": "cut",
        "id": "other-cut",
        "ancestors": [{ "kind": "project", "id": "production" }, { "kind": "episode", "id": "episode" }]
    });
    let mut wrong_p = BTreeMap::new();
    wrong_p.insert("production".into(), parse_production_aggregate("production", "work", 4, &wrong_scope_agg).unwrap());
    assert!(evaluate_capture_purpose("actor", false, Some(&valid_context()), &policy, &wrong_p, now_ms(), None).is_err());
}

#[test]
fn enforces_role_pipeline_stage_and_assignment_boundaries() {
    let ctx = valid_context();
    let (ok_policy, projects) = base_policy_and_projects(Some(enabled_pipeline("story-script", &[], None)));
    assert!(evaluate_capture_purpose("actor", false, Some(&ctx), &ok_policy, &projects, now_ms(), None).is_ok());

    // Full edit with enabled role pipeline still accepts None context when controlled targets exist.
    assert!(evaluate_capture_purpose("owner", true, None, &ok_policy, &projects, now_ms(), None).is_ok());

    // Frozen stage, wrong active stage, or approved pipeline denies capture.
    for rp in [
        enabled_pipeline("story-script", &["story-script"], None),
        enabled_pipeline("storyboard-conte", &[], None),
        enabled_pipeline("story-script", &[], Some(NOW_ISO)),
    ] {
        let (pol, projs) = base_policy_and_projects(Some(rp));
        assert!(evaluate_capture_purpose("actor", false, Some(&ctx), &pol, &projs, now_ms(), None).is_err());
    }

    // Removing assignment from active task revokes controlled target.
    let mut unassigned_agg = valid_aggregate(2, "in-progress", Some("actor"), "active");
    unassigned_agg["tasks"][0]["assignmentIds"] = json!([]);
    let mut projs = BTreeMap::new();
    projs.insert("production".into(), parse_production_aggregate("production", "work", 4, &unassigned_agg).unwrap());
    assert!(evaluate_capture_purpose("actor", false, Some(&ctx), &ok_policy, &projs, now_ms(), None).is_err());
}

#[test]
fn validates_group_ownership_keys_draft_rooms_and_bootstrap_shape() {
    // Valid length-prefixed group ownership key matches studioCrdtProjectionGroupKey.
    assert!(valid_scoped_entity_key("group:4:page5:layer", "page"));
    assert!(!valid_scoped_entity_key("group:4:page5:layer", "other-page"));
    assert!(!valid_scoped_entity_key("group:4:page9:page-root", "page"));
    assert!(!valid_scoped_entity_key("group:99:page5:layer", "page"));
    assert!(valid_scoped_entity_key("stroke:own", "page"));

    // Draft collaboration room checks.
    assert_eq!(validate_draft_room("owner", "draft", true, &[], now_ms()).unwrap(), None);
    let active_room = DraftRoomState { status: "active".into(), owner_user_id: "owner".into(), expires_at_ms: Some(now_ms() + 10_000) };
    assert_eq!(validate_draft_room("owner", "draft", true, std::slice::from_ref(&active_room), now_ms()).unwrap(), Some(now_ms() + 10_000));
    assert!(validate_draft_room("owner", "published", true, std::slice::from_ref(&active_room), now_ms()).is_err());
    assert!(validate_draft_room("owner", "draft", false, std::slice::from_ref(&active_room), now_ms()).is_err());
    assert!(validate_draft_room("other", "draft", true, &[active_room], now_ms()).is_err());
    let expired_room = DraftRoomState { status: "active".into(), owner_user_id: "owner".into(), expires_at_ms: Some(now_ms()) };
    assert!(validate_draft_room("owner", "draft", true, &[expired_room], now_ms()).is_err());
    let promoted = DraftRoomState { status: "promoted".into(), owner_user_id: "owner".into(), expires_at_ms: Some(now_ms() - 1) };
    assert_eq!(validate_draft_room("owner", "published", false, &[promoted], now_ms()).unwrap(), None);

    // Deterministic capture bootstrap shape.
    let d = canonical_sha256_pg(&json!("work"));
    let src_d = "a".repeat(64);
    let ok_pid = format!("review-project-{d}");
    let ok_ws = format!("review-workspace-{d}");
    let ok_aid = format!("review-manuscript-{d}");
    let ok_rid = format!("review-initial-{d}");
    assert!(assert_capture_bootstrap_shape(BootstrapShape {
        work_id: "work", source_digest: &src_d, project_id: &ok_pid, check_project_id: true,
        workspace_id: &ok_ws, artifact_id: &ok_aid, initial_rev_id: &ok_rid, root_graph_hash: &src_d,
    }).is_ok());
    assert!(assert_capture_bootstrap_shape(BootstrapShape {
        work_id: "work", source_digest: &src_d, project_id: "wrong-project", check_project_id: true,
        workspace_id: &ok_ws, artifact_id: &ok_aid, initial_rev_id: &ok_rid, root_graph_hash: &src_d,
    }).is_err());
    assert!(assert_capture_bootstrap_shape(BootstrapShape {
        work_id: "work", source_digest: &src_d, project_id: &ok_pid, check_project_id: true,
        workspace_id: &ok_ws, artifact_id: "arbitrary", initial_rev_id: &ok_rid, root_graph_hash: &src_d,
    }).is_err());
}
