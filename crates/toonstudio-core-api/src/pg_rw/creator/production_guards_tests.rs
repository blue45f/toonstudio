#![forbid(unsafe_code)]
//! `production_guards` SQL 위생, `protected_production_operation` fail-closed 경계,
//! 권한 매트릭스(`resolve_collaboration_access`), `versions[].tasks[].reviewRef` 검증,
//! 인수인계 봉투 무효화 영수증 페이로드·해시 단위 테스트.

use serde_json::{json, Value};

use super::*;
use crate::pg_rw::creator::production_and_workflow::empty_default_workspace_doc;
use crate::pg_rw::creator::{
    assert_no_bare_for_update_on_join, assert_no_runtime_ddl,
    assert_no_secret_or_object_path_projection, assert_sequential_placeholders,
};
use crate::pg_rw::studio_project_graph::capture_attestation::canonical_sha256_pg;
use crate::pg_rw::studio_project_graph::handoff_envelope_basis::{
    COMPLETION_RECEIPT_CONTRACT, HANDOFF_ENVELOPE_CONTRACT, HANDOFF_ENVELOPE_INVALIDATED_CONTRACT,
};
use crate::pg_rw::studio_project_graph::{resolve_collaboration_access, CollaborationRole};

fn sample_task(id: &str, stage: &str) -> Value {
    json!({
        "id": id,
        "title": "작업",
        "stage": stage,
        "status": "todo",
        "hierarchyNodeId": Value::Null,
        "assigneeIds": [],
    })
}

fn sample_review(id: &str, approval_required: bool, status: &str) -> Value {
    json!({
        "id": id,
        "title": "검수",
        "approvalRequired": approval_required,
        "status": status,
    })
}

fn sample_ref(work_id: &str, comment_id: &str) -> Value {
    json!({
        "subject": {
            "schemaVersion": 1,
            "workId": work_id,
            "projectId": "proj-1",
            "artifactId": "art-1",
            "reviewId": "rev-1",
            "revisionId": "snap-1",
            "rootGraphHash": "a".repeat(64),
        },
        "commentId": comment_id,
        "handoffId": "handoff-1",
    })
}

#[test]
fn enforces_sql_hygiene_and_array_parameter_binding() {
    for (sql, count) in [
        (SELECT_AFFECTED_HANDOFF_ENVELOPES_SQL, 3),
        (LOCK_REVIEW_REF_COMMENT_FOR_SHARE_SQL, 7),
        (LOCK_REVIEW_COMMENT_ASSIGNEES_FOR_SHARE_SQL, 1),
        (LOCK_ELIGIBLE_EDITORS_FOR_SHARE_SQL, 1),
    ] {
        assert_no_runtime_ddl(sql);
        assert_no_secret_or_object_path_projection(sql);
        assert_no_bare_for_update_on_join(sql);
        assert_sequential_placeholders(sql, count);
    }
    assert!(SELECT_AFFECTED_HANDOFF_ENVELOPES_SQL.contains("studio-handoff-envelope-v1"));
    assert!(SELECT_AFFECTED_HANDOFF_ENVELOPES_SQL.contains("ANY($2::text[])"));
    assert!(SELECT_AFFECTED_HANDOFF_ENVELOPES_SQL.contains("ANY($3::text[])"));
    assert!(SELECT_AFFECTED_HANDOFF_ENVELOPES_SQL.contains(r#"->'recipient'->>'roleAssignmentId'"#));
    assert!(SELECT_AFFECTED_HANDOFF_ENVELOPES_SQL.contains(r#"->'brief'->>'id'"#));
    assert!(LOCK_REVIEW_REF_COMMENT_FOR_SHARE_SQL.contains("FOR SHARE OF c, r, rev, a, p"));
    assert!(LOCK_REVIEW_REF_COMMENT_FOR_SHARE_SQL.contains("'review-snapshot'"));
    assert!(LOCK_ELIGIBLE_EDITORS_FOR_SHARE_SQL.contains("'admin', 'editor'"));
    assert!(INSERT_INVALIDATION_RECEIPT_SQL.contains("ON CONFLICT DO NOTHING"));
}

#[test]
fn matches_collaboration_permission_matrix_for_production_writes() {
    let cases = [
        ("owner-1", None, None, true, true, Some(CollaborationRole::Owner)),
        ("admin-1", Some("admin"), Some("active"), true, true, Some(CollaborationRole::Admin)),
        ("editor-1", Some("editor"), Some("active"), true, false, Some(CollaborationRole::Editor)),
        ("commenter-1", Some("commenter"), Some("active"), false, false, Some(CollaborationRole::Commenter)),
        ("viewer-1", Some("viewer"), Some("active"), false, false, Some(CollaborationRole::Viewer)),
        ("pending-admin", Some("admin"), Some("pending"), false, false, Some(CollaborationRole::Admin)),
        ("pending-editor", Some("editor"), Some("pending"), false, false, Some(CollaborationRole::Editor)),
        ("declined-admin", Some("admin"), Some("declined"), false, false, Some(CollaborationRole::Admin)),
        ("stranger", None, None, false, false, None),
    ];
    for (actor, role, status, expect_edit, expect_manage, expect_role) in cases {
        let access = resolve_collaboration_access(actor, "owner-1", role, status);
        assert_eq!(access.edit, expect_edit, "edit mismatch for {actor}");
        assert_eq!(access.manage_members, expect_manage, "manage_members mismatch for {actor}");
        assert_eq!(access.role, expect_role, "role mismatch for {actor}");
        if actor == "declined-admin" || actor == "stranger" {
            assert!(!access.view && !access.comment && !access.respond_invite, "denied access flags for {actor}");
        }
    }
}

#[test]
fn protected_production_operation_allows_ordinary_edits_and_blocks_protected_and_malformed() {
    let current = empty_default_workspace_doc("work-1");

    // 기본 빈 문서에 일반 편집(제목, 일반 단계 작업, 승인 불필요 검수)은 editor에게 허용된다.
    let mut ordinary = current.clone();
    ordinary["title"] = json!("새 제목");
    ordinary["tasks"] = json!([sample_task("t1", "lineart")]);
    ordinary["reviews"] = json!([sample_review("r1", false, "resolved")]);
    assert_eq!(protected_production_operation(&current, &ordinary), None);

    // 역할·멤버 변경 및 누락/비배열은 manage-roles 차단.
    let mut members = current.clone();
    members["members"] = json!(["디렉터"]);
    assert_eq!(protected_production_operation(&current, &members), Some(MSG_MANAGE_ROLES));
    let mut roles = current.clone();
    roles["roleAssignments"] = json!([{ "id": "role-1" }]);
    assert_eq!(protected_production_operation(&current, &roles), Some(MSG_MANAGE_ROLES));
    let mut missing_members = current.clone();
    missing_members.as_object_mut().unwrap().remove("members");
    assert_eq!(protected_production_operation(&current, &missing_members), Some(MSG_MANAGE_ROLES));

    // approved / publishing 진입·이탈·삭제 차단.
    let mut to_approved = current.clone();
    to_approved["tasks"] = json!([sample_task("t1", "approved")]);
    assert_eq!(protected_production_operation(&current, &to_approved), Some(MSG_APPROVE));
    assert_eq!(protected_production_operation(&to_approved, &ordinary), Some(MSG_APPROVE));
    assert_eq!(protected_production_operation(&to_approved, &current), Some(MSG_APPROVE));

    let mut to_publishing = current.clone();
    to_publishing["tasks"] = json!([sample_task("t1", "publishing")]);
    assert_eq!(protected_production_operation(&current, &to_publishing), Some(MSG_PUBLISH));
    assert_eq!(protected_production_operation(&to_publishing, &to_approved), Some(MSG_PUBLISH));
    assert_eq!(protected_production_operation(&to_publishing, &current), Some(MSG_PUBLISH));

    // approvalRequired 검수 경계 차단.
    let mut open_gate = current.clone();
    open_gate["reviews"] = json!([sample_review("r1", true, "open")]);
    let mut resolved_gate = current.clone();
    resolved_gate["reviews"] = json!([sample_review("r1", true, "resolved")]);
    let mut dropped_flag = current.clone();
    dropped_flag["reviews"] = json!([sample_review("r1", false, "open")]);
    assert_eq!(protected_production_operation(&current, &resolved_gate), Some(MSG_APPROVE));
    assert_eq!(protected_production_operation(&open_gate, &resolved_gate), Some(MSG_APPROVE));
    assert_eq!(protected_production_operation(&open_gate, &dropped_flag), Some(MSG_APPROVE));
    assert_eq!(protected_production_operation(&open_gate, &current), Some(MSG_APPROVE));

    // 비정상·누락 타입 및 중복 ID는 모두 fail-closed!
    for bad_tasks in [
        json!("not-an-array"),
        json!([null]),
        json!([{ "stage": "lineart" }]),
        json!([{ "id": 123, "stage": "lineart" }]),
        json!([{ "id": "", "stage": "lineart" }]),
        json!([{ "id": "t1" }]),
        json!([{ "id": "t1", "stage": 42 }]),
        json!([{ "id": "t1", "stage": "" }]),
        json!([sample_task("t1", "lineart"), sample_task("t1", "approved")]),
    ] {
        let mut bad = current.clone();
        bad["tasks"] = bad_tasks.clone();
        assert!(
            protected_production_operation(&current, &bad).is_some(),
            "malformed next.tasks must fail closed: {bad_tasks}"
        );
        assert!(
            protected_production_operation(&bad, &current).is_some(),
            "malformed current.tasks must fail closed: {bad_tasks}"
        );
    }
    for bad_reviews in [
        json!("not-an-array"),
        json!([null]),
        json!([{ "approvalRequired": false, "status": "open" }]),
        json!([{ "id": "", "approvalRequired": false, "status": "open" }]),
        json!([{ "id": "r1", "status": "open" }]),
        json!([{ "id": "r1", "approvalRequired": "false", "status": "open" }]),
        json!([{ "id": "r1", "approvalRequired": false }]),
        json!([{ "id": "r1", "approvalRequired": false, "status": "approved" }]),
        json!([sample_review("r1", true, "open"), sample_review("r1", false, "open")]),
    ] {
        let mut bad = current.clone();
        bad["reviews"] = bad_reviews.clone();
        assert!(
            protected_production_operation(&current, &bad).is_some(),
            "malformed next.reviews must fail closed: {bad_reviews}"
        );
        assert!(
            protected_production_operation(&bad, &current).is_some(),
            "malformed current.reviews must fail closed: {bad_reviews}"
        );
    }
}

#[test]
fn validates_review_ref_work_ids_across_tasks_and_versions() {
    let mut ok = empty_default_workspace_doc("work-1");
    ok["tasks"] = json!([{ "id": "t1", "reviewRef": sample_ref("work-1", "c1") }]);
    ok["versions"] = json!([{ "id": "v1", "tasks": [{ "id": "t1", "reviewRef": sample_ref("work-1", "c2") }] }]);
    assert!(check_review_ref_work_ids("work-1", &ok).is_ok());

    let mut bad_task = ok.clone();
    bad_task["tasks"][0]["reviewRef"] = sample_ref("other-work", "c1");
    assert!(matches!(
        check_review_ref_work_ids("work-1", &bad_task),
        Err(PgRwError::Conflict { code: Some(ref c), .. }) if c == REVIEW_REF_INVALID_CODE
    ));

    let mut bad_version = ok.clone();
    bad_version["versions"][0]["tasks"][0]["reviewRef"] = sample_ref("other-work", "c2");
    assert!(matches!(
        check_review_ref_work_ids("work-1", &bad_version),
        Err(PgRwError::Conflict { code: Some(ref c), .. }) if c == REVIEW_REF_INVALID_CODE
    ));

    let mut null_ref = ok;
    null_ref["versions"][0]["tasks"][0]["reviewRef"] = Value::Null;
    assert!(matches!(
        check_review_ref_work_ids("work-1", &null_ref),
        Err(PgRwError::Conflict { code: Some(ref c), .. }) if c == REVIEW_REF_INVALID_CODE
    ));
}

#[test]
fn builds_handoff_invalidation_receipts_targeting_replacement_artifact_and_revision() {
    let at = "2026-09-20T00:00:00.000001Z";
    let orig_pin = json!({
        "schemaVersion": 1, "workId": "work-1", "projectId": "proj-1",
        "artifactId": "orig-artifact", "reviewId": "orig-review",
        "revisionId": "orig-revision", "rootGraphHash": "a".repeat(64)
    });
    let repl_pin = json!({
        "schemaVersion": 1, "workId": "work-1", "projectId": "proj-1",
        "artifactId": "repl-artifact", "reviewId": "repl-review",
        "revisionId": "repl-revision", "rootGraphHash": "b".repeat(64)
    });
    let completion = json!({
        "contract": COMPLETION_RECEIPT_CONTRACT,
        "workId": "work-1", "taskId": "task-1", "requestId": "req-1",
        "reference": { "subject": orig_pin, "commentId": "cmt-1", "handoffId": "handoff-1" },
        "replacement": repl_pin,
        "criteria": ["기준 A"],
        "resolution": { "revisionId": "sub-1", "resolvedBy": "owner-1", "updatedAt": at },
        "proofDigest": "c".repeat(64),
        "workspaceRevision": 2,
        "completedBy": "owner-1",
        "completedAt": at,
    });
    let valid_response = json!({
        "contract": HANDOFF_ENVELOPE_CONTRACT,
        "envelope": {
            "contract": HANDOFF_ENVELOPE_CONTRACT,
            "id": "env-1", "workId": "work-1", "taskId": "task-1", "taskTitle": "선화 수정",
            "senderUserId": "owner-1",
            "recipient": { "userId": "editor-1", "roleAssignmentId": "role-1" },
            "createdAt": at,
            "completion": completion,
            "brief": {
                "id": "handoff-1", "fromRole": "story", "toRole": "lineart",
                "scenePurpose": "목적", "emotionalBeat": "",
                "mustShow": [], "continuityNotes": [], "lockedFields": [],
                "acceptanceCriteria": ["기준 A"]
            },
            "remainingIssues": [],
            "usageConditions": "선화 작업용",
            "remainingNotes": ""
        }
    });
    let malformed = json!({ "contract": HANDOFF_ENVELOPE_CONTRACT, "envelope": { "broken": true } });
    let out = build_handoff_invalidations("work-1", 5, &[valid_response, malformed]);
    assert_eq!(out.len(), 1);
    let (artifact_id, revision_id, payload) = &out[0];
    assert_eq!(artifact_id, "repl-artifact");
    assert_eq!(revision_id, "repl-revision");
    assert_eq!(
        payload,
        &json!({
            "contract": HANDOFF_ENVELOPE_INVALIDATED_CONTRACT,
            "workId": "work-1",
            "envelopeId": "env-1",
            "workspaceRevision": 5,
            "reason": "recipient-or-brief-changed",
        })
    );
    let key = compute_handoff_invalidation_key("actor-1", payload);
    assert_eq!(
        key,
        canonical_sha256_pg(&json!({ "invalidation": payload, "actorUserId": "actor-1" }))
    );
    assert_ne!(
        key,
        canonical_sha256_pg(&json!({
            "contract": HANDOFF_ENVELOPE_INVALIDATED_CONTRACT,
            "invalidation": payload,
            "actorUserId": "actor-1"
        }))
    );
}
