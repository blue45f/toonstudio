#![forbid(unsafe_code)]
//! `studio-review-task-completion-v1` / `studio-review-task-completion-invalidated-v1` 계약·SQL 위생 테스트.

use serde_json::{json, Value};

use super::*;
use crate::pg_rw::creator::{
    assert_no_runtime_ddl, assert_no_secret_or_object_path_projection,
    assert_sequential_placeholders, assert_tz_utc_to_char,
};
use crate::pg_rw::studio_project_graph::assert_naive_utc_join_safe;

fn sample_pin(review_id: &str, revision_id: &str, hash_ch: &str) -> CaptureSubjectPin {
    CaptureSubjectPin {
        schema_version: 1,
        work_id: "work".into(),
        project_id: "project".into(),
        artifact_id: "artifact".into(),
        review_id: review_id.into(),
        revision_id: revision_id.into(),
        root_graph_hash: hash_ch.repeat(64),
    }
}

fn sample_fixture() -> (Value, Value) {
    let pin = json!({
        "schemaVersion": 1,
        "workId": "work",
        "projectId": "project",
        "artifactId": "artifact",
        "reviewId": "review",
        "revisionId": "snapshot",
        "rootGraphHash": "a".repeat(64),
    });
    let reference = json!({
        "subject": pin,
        "commentId": "comment",
        "handoffId": "handoff",
    });
    let replacement = sample_pin("new-review", "new-snapshot", "b");
    let at = "2026-09-20T00:00:00.000001Z";
    let receipt = build_completion_receipt(
        "work",
        "선화 수정 1",
        "intent",
        &reference,
        &replacement,
        &["A".into()],
        &json!({ "revisionId": "submission", "resolvedBy": "actor", "updatedAt": at }),
        &"c".repeat(64),
        2,
        "actor",
        at,
    );
    let task = json!({
        "id": "선화 수정 1",
        "title": "Task",
        "owner": "",
        "due": "2026-09-20",
        "progress": 100,
        "status": "done",
        "stage": "lineart",
        "priority": "normal",
        "role": Value::Null,
        "hierarchyNodeId": "episode",
        "dependencyIds": [],
        "assigneeIds": [],
        "reviewerIds": [],
        "blockedReason": "",
        "reviewRef": reference,
    });
    let mut other = task.clone();
    other["id"] = json!("other");
    other.as_object_mut().unwrap().remove("reviewRef");
    let document = json!({
        "schemaVersion": 3,
        "revision": 2,
        "scopeKey": "work:work",
        "title": "Work",
        "updatedAt": at,
        "tasks": [task, other],
        "reviews": [],
        "hierarchy": [
            { "id": "episode", "kind": "episode", "parentId": Value::Null, "title": "Episode", "order": 0, "pageId": Value::Null }
        ],
        "roleAssignments": [],
        "handoffs": [{
            "id": "handoff",
            "hierarchyNodeId": "episode",
            "fromRole": "story",
            "toRole": "lineart",
            "status": "ready",
            "scenePurpose": "",
            "emotionalBeat": "",
            "mustShow": [],
            "continuityNotes": [],
            "lockedFields": [],
            "acceptanceCriteria": ["A"],
            "createdBy": "",
            "assignedTo": "",
            "updatedAt": at,
        }],
        "versions": [],
        "slides": [],
        "members": [],
        "inviteToken": Value::Null,
    });
    (receipt, document)
}

#[test]
fn enforces_sql_hygiene_and_shared_contract_constants() {
    for (sql, count) in [
        (NOW_UTC_US_SQL, 0),
        (MONOTONIC_WS_CLOCK_SQL, 2),
        (SELECT_COMPLETION_RECEIPT_BY_KEY_SQL, 3),
        (UPDATE_COMPLETION_WORKSPACE_SQL, 6),
        (INSERT_COMPLETION_RECEIPT_SQL, 7),
        (crate::pg_rw::creator::review_task_completion_invalidation::SELECT_WORK_COMPLETIONS_FOR_TASKS_SQL, 2),
        (crate::pg_rw::creator::review_task_completion_invalidation::INSERT_INVALIDATION_RECEIPT_SQL, 7),
    ] {
        assert_no_runtime_ddl(sql);
        assert_no_secret_or_object_path_projection(sql);
        assert_naive_utc_join_safe(sql);
        assert_sequential_placeholders(sql, count);
    }
    assert_tz_utc_to_char(MONOTONIC_WS_CLOCK_SQL, "clock_timestamp()");
    assert!(
        crate::pg_rw::creator::review_task_completion_invalidation::SELECT_WORK_COMPLETIONS_FOR_TASKS_SQL
            .contains("studio-review-task-completion-v1")
    );
    assert!(
        crate::pg_rw::creator::review_task_completion_invalidation::INSERT_INVALIDATION_RECEIPT_SQL
            .contains("ON CONFLICT DO NOTHING")
    );
    assert!(!INSERT_COMPLETION_RECEIPT_SQL.contains("ON CONFLICT DO NOTHING"));
    assert_eq!(REVIEW_COMPLETION_CONTRACT, "studio-review-task-completion-v1");
    assert_eq!(
        REVIEW_COMPLETION_INVALIDATED_CONTRACT,
        "studio-review-task-completion-invalidated-v1"
    );
}

#[test]
fn validates_strict_completion_input_and_receipt_payload_shape() {
    let valid = json!({
        "requestId": "req-1",
        "baseRevision": 0,
        "proofDigest": "a".repeat(64),
        "confirmedCriteria": ["기준 1"],
    });
    let parsed = parse_completion_input(&valid).expect("valid input");
    assert_eq!(parsed.base_revision, 0);
    assert_eq!(
        compute_completion_request_hash(&parsed),
        canonical_sha256_pg(&valid)
    );

    let mut extra = valid.clone();
    extra["completedBy"] = json!("attacker");
    assert_eq!(parse_completion_input(&extra).err(), Some("criteria"));

    let mut upper_hex = valid.clone();
    upper_hex["proofDigest"] = json!("A".repeat(64));
    assert_eq!(parse_completion_input(&upper_hex).err(), Some("criteria"));

    let mut empty_criteria = valid.clone();
    empty_criteria["confirmedCriteria"] = json!([]);
    assert_eq!(parse_completion_input(&empty_criteria).err(), Some("criteria"));

    let mut bad_req_id = valid;
    bad_req_id["requestId"] = json!("../bad");
    assert_eq!(parse_completion_input(&bad_req_id).err(), Some("criteria"));

    let (receipt, _) = sample_fixture();
    assert!(parse_completion_receipt(&receipt).is_some());
    assert_eq!(
        receipt.as_object().unwrap().len(),
        12,
        "completion receipt must carry exact 12 NestJS contract keys"
    );
    assert_eq!(receipt["contract"], json!("studio-review-task-completion-v1"));
    assert_eq!(receipt["completedAt"], json!("2026-09-20T00:00:00.000001Z"));
}

#[test]
fn matches_nestjs_invalidation_semantics_and_microsecond_sensitivity() {
    let (receipt, document) = sample_fixture();
    let fp = canonical_sha256_pg(&receipt);

    // 무관한 작업/제목/정수·실수 progress 표기 차이는 무효화하지 않는다.
    let mut unrelated = document.clone();
    unrelated["revision"] = json!(3);
    unrelated["title"] = json!("Rename");
    unrelated["tasks"][0]["title"] = json!("Clearer label");
    unrelated["tasks"][0]["progress"] = json!(100.0);
    unrelated["tasks"][1]["status"] = json!("doing");
    unrelated["tasks"][1]["progress"] = json!(10);
    assert!(review_task_completion_changed_tasks(&document, &unrelated).is_empty());
    assert!(review_task_completion_invalidations("work", &document, &unrelated, 3, std::slice::from_ref(&receipt)).is_empty());

    // A -> B -> A 기준 변경은 원본 영수증을 보존한 채 두 번 모두 무효화 영수증을 만든다.
    let mut b = document.clone();
    b["revision"] = json!(3);
    b["handoffs"][0]["acceptanceCriteria"] = json!(["B"]);
    let mut a = document.clone();
    a["revision"] = json!(4);
    let inv_ab = review_task_completion_invalidations("work", &document, &b, 3, std::slice::from_ref(&receipt));
    let inv_ba = review_task_completion_invalidations("work", &b, &a, 4, std::slice::from_ref(&receipt));
    assert_eq!(inv_ab.len(), 1);
    assert_eq!(inv_ba.len(), 1);
    assert_eq!(inv_ab[0]["contract"], json!("studio-review-task-completion-invalidated-v1"));
    assert_eq!(inv_ab[0]["workId"], json!("work"));
    assert_eq!(inv_ab[0]["taskId"], json!("선화 수정 1"));
    assert_eq!(inv_ab[0]["completionFingerprint"], json!(fp));
    assert_eq!(inv_ab[0]["workspaceRevision"], json!(3));
    assert_eq!(inv_ba[0]["workspaceRevision"], json!(4));
    // artifactId/revisionId는 replacement가 아니라 original reference.subject 기준.
    assert_eq!(inv_ab[0]["artifactId"], json!("artifact"));
    assert_eq!(inv_ab[0]["revisionId"], json!("snapshot"));
    assert_eq!(inv_ab[0].as_object().unwrap().len(), 7);
    assert_ne!(
        compute_invalidation_key("actor", &inv_ab[0]),
        compute_invalidation_key("actor", &inv_ba[0])
    );

    // status / progress / reviewRef / delete / hierarchy.parentId / hierarchy.pageId 변경 감지.
    let mut status_changed = document.clone();
    status_changed["tasks"][0]["status"] = json!("todo");
    assert_eq!(review_task_completion_invalidations("work", &document, &status_changed, 3, std::slice::from_ref(&receipt)).len(), 1);

    let mut progress_changed = document.clone();
    progress_changed["tasks"][0]["progress"] = json!(99);
    assert_eq!(review_task_completion_invalidations("work", &document, &progress_changed, 3, std::slice::from_ref(&receipt)).len(), 1);

    let mut link_changed = document.clone();
    link_changed["tasks"][0]["reviewRef"]["commentId"] = json!("another-comment");
    assert_eq!(review_task_completion_invalidations("work", &document, &link_changed, 3, std::slice::from_ref(&receipt)).len(), 1);

    let mut deleted = document.clone();
    deleted["tasks"].as_array_mut().unwrap().remove(0);
    assert_eq!(review_task_completion_invalidations("work", &document, &deleted, 3, std::slice::from_ref(&receipt)).len(), 1);

    let mut page_doc = document.clone();
    page_doc["hierarchy"].as_array_mut().unwrap().push(json!({
        "id": "page-node", "kind": "page", "parentId": "episode", "title": "Page", "order": 0, "pageId": "source-page-A"
    }));
    page_doc["tasks"][0]["hierarchyNodeId"] = json!("page-node");
    page_doc["handoffs"][0]["hierarchyNodeId"] = json!("page-node");
    let mut rebound = page_doc.clone();
    rebound["hierarchy"][1]["pageId"] = json!("source-page-B");
    assert_eq!(review_task_completion_invalidations("work", &page_doc, &rebound, 3, std::slice::from_ref(&receipt)).len(), 1);

    // 같은 밀리초 내 마이크로초 차이는 서로 다른 digest.
    let mut later = receipt.clone();
    later["resolution"]["updatedAt"] = json!("2026-09-20T00:00:00.000002Z");
    assert_ne!(canonical_sha256_pg(&receipt["resolution"]), canonical_sha256_pg(&later["resolution"]));

    // 다른 workId 영수증과 손상된 영수증은 무시.
    assert!(review_task_completion_invalidations("other-work", &document, &b, 3, std::slice::from_ref(&receipt)).is_empty());
    assert!(review_task_completion_invalidations("work", &document, &b, 3, &[json!({ "contract": "broken" })]).is_empty());
}

#[test]
fn computes_distinct_idempotency_keys_across_actor_work_task_request() {
    let base = compute_completion_key("actor-1", "work-1", "선화 수정 1", "req-1");
    assert_eq!(base.len(), 64);
    assert_ne!(base, compute_completion_key("actor-2", "work-1", "선화 수정 1", "req-1"));
    assert_ne!(base, compute_completion_key("actor-1", "work-2", "선화 수정 1", "req-1"));
    assert_ne!(base, compute_completion_key("actor-1", "work-1", "다른 작업", "req-1"));
    assert_ne!(base, compute_completion_key("actor-1", "work-1", "선화 수정 1", "req-2"));
}
