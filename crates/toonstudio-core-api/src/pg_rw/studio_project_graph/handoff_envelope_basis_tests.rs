#![forbid(unsafe_code)]
//! `studio-handoff-envelope` 상태 우선순위·다이제스트·트림 멱등성·역할 범위 단위 테스트.

use serde_json::{json, Value};

use super::*;

fn sample_doc() -> Value {
    json!({
        "schemaVersion": 3,
        "revision": 2,
        "scopeKey": "work:work",
        "title": "Work",
        "updatedAt": "2026-09-20T00:00:00.000001Z",
        "tasks": [{
            "id": "선화 수정 1",
            "title": "Task",
            "hierarchyNodeId": "scene-1",
            "status": "done",
            "progress": 100,
            "reviewRef": {
                "subject": {
                    "schemaVersion": 1, "workId": "work", "projectId": "project",
                    "artifactId": "artifact", "reviewId": "review",
                    "revisionId": "snapshot", "rootGraphHash": "a".repeat(64)
                },
                "commentId": "comment",
                "handoffId": "handoff"
            }
        }],
        "hierarchy": [
            { "id": "ep-1", "kind": "episode", "parentId": null, "title": "E", "order": 0, "pageId": null },
            { "id": "seq-1", "kind": "sequence", "parentId": "ep-1", "title": "Q", "order": 0, "pageId": null },
            { "id": "scene-1", "kind": "scene", "parentId": "seq-1", "title": "S", "order": 0, "pageId": null }
        ],
        "roleAssignments": [
            { "id": "role", "memberId": "recipient", "displayName": "선화", "roles": ["lineart", "color"], "hierarchyNodeId": "ep-1" }
        ],
        "handoffs": [{
            "id": "handoff", "hierarchyNodeId": "scene-1", "fromRole": "story", "toRole": "lineart",
            "scenePurpose": "목적", "emotionalBeat": "", "mustShow": [], "continuityNotes": [],
            "lockedFields": ["dialogue"], "acceptanceCriteria": ["A"]
        }]
    })
}

fn sample_stored(sender: &str, recipient: &str) -> StoredEnvelope {
    let pin = json!({
        "schemaVersion": 1, "workId": "work", "projectId": "project",
        "artifactId": "artifact", "reviewId": "review",
        "revisionId": "snapshot", "rootGraphHash": "a".repeat(64)
    });
    let replacement = json!({
        "schemaVersion": 1, "workId": "work", "projectId": "project",
        "artifactId": "artifact", "reviewId": "new-review",
        "revisionId": "new-snapshot", "rootGraphHash": "b".repeat(64)
    });
    let at = "2026-09-20T00:00:00.000001Z";
    let completion = json!({
        "contract": COMPLETION_RECEIPT_CONTRACT,
        "workId": "work", "taskId": "선화 수정 1", "requestId": "done",
        "reference": { "subject": pin, "commentId": "comment", "handoffId": "handoff" },
        "replacement": replacement,
        "criteria": ["A"],
        "resolution": { "revisionId": "submission", "resolvedBy": sender, "updatedAt": at },
        "proofDigest": "c".repeat(64),
        "workspaceRevision": 2,
        "completedBy": sender,
        "completedAt": at
    });
    let envelope = json!({
        "contract": HANDOFF_ENVELOPE_CONTRACT,
        "id": "envelope-1", "workId": "work", "taskId": "선화 수정 1", "taskTitle": "Task",
        "senderUserId": sender,
        "recipient": { "userId": recipient, "roleAssignmentId": "role" },
        "createdAt": at,
        "completion": completion,
        "brief": {
            "id": "handoff", "fromRole": "story", "toRole": "lineart",
            "scenePurpose": "목적", "emotionalBeat": "",
            "mustShow": [], "continuityNotes": [], "lockedFields": [],
            "acceptanceCriteria": ["A"]
        },
        "remainingIssues": [{
            "commentId": "pending", "reviewId": "new-review", "revisionId": "new-snapshot",
            "body": "미해결", "severity": "note", "status": "open", "updatedAt": at
        }],
        "usageConditions": "이 장면의 선화 작업용",
        "remainingNotes": ""
    });
    let raw = json!({
        "contract": HANDOFF_ENVELOPE_CONTRACT,
        "envelopeDigest": canonical_sha256_pg(&envelope),
        "recipientBindingDigest": "d".repeat(64),
        "completionFingerprint": canonical_sha256_pg(&completion),
        "envelope": envelope,
    });
    parse_stored_envelope(&raw).expect("valid stored envelope")
}

#[test]
fn enforces_status_precedence_and_participant_capabilities() {
    assert_eq!(resolve_envelope_status(true, false, true, true), "cancelled");
    assert_eq!(resolve_envelope_status(true, true, true, true), "cancelled");
    assert_eq!(resolve_envelope_status(false, false, true, true), "changed");
    assert_eq!(resolve_envelope_status(false, true, true, true), "accepted");
    assert_eq!(resolve_envelope_status(false, true, false, true), "read");
    assert_eq!(resolve_envelope_status(false, true, false, false), "delivered");

    let stored = sample_stored("owner", "recipient");
    let open_ev = ActionRecord {
        work_id: "work".into(), envelope_id: "envelope-1".into(),
        phase: EnvelopeActionPhase::Open, envelope_digest: stored.envelope_digest.clone(),
        evidence: ActionEvidence { actor_user_id: "recipient".into(), request_id: "r1".into(), at: "2026-09-20T00:00:01Z".into() },
    };
    let accept_ev = ActionRecord {
        work_id: "work".into(), envelope_id: "envelope-1".into(),
        phase: EnvelopeActionPhase::Accept, envelope_digest: stored.envelope_digest.clone(),
        evidence: ActionEvidence { actor_user_id: "recipient".into(), request_id: "r2".into(), at: "2026-09-20T00:00:02Z".into() },
    };
    let cancel_ev = ActionRecord {
        work_id: "work".into(), envelope_id: "envelope-1".into(),
        phase: EnvelopeActionPhase::Cancel, envelope_digest: stored.envelope_digest.clone(),
        evidence: ActionEvidence { actor_user_id: "owner".into(), request_id: "r3".into(), at: "2026-09-20T00:00:03Z".into() },
    };

    let delivered = build_envelope_view(&stored, &[], true, "recipient", false);
    assert_eq!(delivered["status"], "delivered");
    assert_eq!(delivered["canAccept"], false);
    assert_eq!(delivered["canCancel"], false);

    let read_rec = build_envelope_view(&stored, std::slice::from_ref(&open_ev), true, "recipient", false);
    assert_eq!(read_rec["status"], "read");
    assert_eq!(read_rec["canAccept"], true);
    let read_sender = build_envelope_view(&stored, std::slice::from_ref(&open_ev), true, "owner", true);
    assert_eq!(read_sender["canAccept"], false);
    assert_eq!(read_sender["canCancel"], true);
    let read_sender_viewer = build_envelope_view(&stored, std::slice::from_ref(&open_ev), true, "owner", false);
    assert_eq!(read_sender_viewer["canCancel"], false);

    let accepted = build_envelope_view(&stored, &[open_ev.clone(), accept_ev.clone()], true, "recipient", false);
    assert_eq!(accepted["status"], "accepted");
    assert_eq!(accepted["canAccept"], false);

    let changed = build_envelope_view(&stored, &[open_ev.clone(), accept_ev.clone()], false, "recipient", false);
    assert_eq!(changed["status"], "changed");
    assert_eq!(changed["canAccept"], false);

    let cancelled = build_envelope_view(&stored, &[open_ev, accept_ev, cancel_ev], false, "owner", true);
    assert_eq!(cancelled["status"], "cancelled");
    assert_eq!(cancelled["canCancel"], false);

    let sent_sum = build_list_summary(&stored, "delivered", "owner");
    assert_eq!(sent_sum["direction"], "sent");
    let recv_sum = build_list_summary(&stored, "read", "recipient");
    assert_eq!(recv_sum["direction"], "received");
}

#[test]
fn validates_digests_tampering_and_create_trimming_idempotency_hash() {
    let stored = sample_stored("owner", "recipient");
    let mut bad_env = json!({
        "contract": HANDOFF_ENVELOPE_CONTRACT,
        "envelope": stored.envelope,
        "envelopeDigest": "0".repeat(64),
        "recipientBindingDigest": stored.recipient_binding_digest,
        "completionFingerprint": stored.completion_fingerprint,
    });
    assert_eq!(parse_stored_envelope(&bad_env).err(), Some("unavailable"));
    bad_env["envelopeDigest"] = json!(stored.envelope_digest);
    bad_env["completionFingerprint"] = json!("f".repeat(64));
    assert_eq!(parse_stored_envelope(&bad_env).err(), Some("unavailable"));

    let a = parse_create_input(&json!({
        "envelopeId": "env-1", "taskId": "선화 수정 1", "baseRevision": 2,
        "completionFingerprint": "a".repeat(64),
        "recipient": { "userId": "recipient", "roleAssignmentId": "role" },
        "recipientBindingDigest": "b".repeat(64),
        "usageConditions": "  선화 작업용  ",
        "remainingNotes": "  "
    })).expect("trimmed create");
    let b = parse_create_input(&json!({
        "envelopeId": "env-1", "taskId": "선화 수정 1", "baseRevision": 2,
        "completionFingerprint": "a".repeat(64),
        "recipient": { "userId": "recipient", "roleAssignmentId": "role" },
        "recipientBindingDigest": "b".repeat(64),
        "usageConditions": "선화 작업용",
        "remainingNotes": ""
    })).expect("clean create");
    assert_eq!(canonical_sha256_pg(&a.to_canonical_value()), canonical_sha256_pg(&b.to_canonical_value()));
    let mut c = b;
    c.usage_conditions = "다른 조건".into();
    assert_ne!(canonical_sha256_pg(&a.to_canonical_value()), canonical_sha256_pg(&c.to_canonical_value()));

    assert!(parse_action_input(&json!({ "requestId": "r1", "envelopeDigest": "a".repeat(64), "confirmed": true }), true).is_ok());
    assert!(parse_action_input(&json!({ "requestId": "r1", "envelopeDigest": "a".repeat(64), "confirmed": false }), true).is_err());
    assert!(parse_action_input(&json!({ "requestId": "r1", "envelopeDigest": "a".repeat(64) }), true).is_err());
    assert!(parse_action_input(&json!({ "requestId": "r1", "envelopeDigest": "a".repeat(64), "confirmed": true }), false).is_err());
}

#[test]
fn checks_role_coverage_lineage_and_basis_sensitivity() {
    let doc = sample_doc();
    let nodes = parse_hierarchy_nodes(&doc).expect("hierarchy");
    assert!(role_assignment_covers_task(Some("scene-1"), Some("ep-1"), &nodes));
    assert!(role_assignment_covers_task(Some("scene-1"), None, &nodes));
    assert!(!role_assignment_covers_task(Some("ep-1"), Some("scene-1"), &nodes));
    assert!(!role_assignment_covers_task(Some("missing"), Some("ep-1"), &nodes));
    let cyclic = vec![
        ("a".into(), Some("b".into()), None, None),
        ("b".into(), Some("a".into()), None, None),
    ];
    assert!(!role_assignment_covers_task(Some("a"), Some("b"), &cyclic));

    let mut renamed = doc.clone();
    renamed["roleAssignments"][0]["displayName"] = json!("이름만 변경");
    renamed["hierarchy"][0]["title"] = json!("제목 변경");
    assert_eq!(handoff_role_basis(&doc, "role"), handoff_role_basis(&renamed, "role"));
    let basis = handoff_role_basis(&doc, "role").expect("basis");
    assert_eq!(basis["roles"], json!(["color", "lineart"]));
    let d1 = compute_recipient_binding_digest("recipient", false, Some("inv-1"), "1", Some(&basis));
    let d2 = compute_recipient_binding_digest("recipient", false, Some("inv-1"), "2", Some(&basis));
    let d3 = compute_recipient_binding_digest("recipient", false, Some("inv-2"), "1", Some(&basis));
    assert_ne!(d1, d2);
    assert_ne!(d1, d3);
    assert_ne!(
        compute_recipient_binding_digest("owner", true, Some("ignored"), "1", Some(&basis)),
        compute_recipient_binding_digest("owner", false, Some("ignored"), "1", Some(&basis)),
    );
    assert_eq!(
        compute_recipient_binding_digest("owner", true, Some("a"), "1", Some(&basis)),
        compute_recipient_binding_digest("owner", true, Some("b"), "1", Some(&basis)),
    );

    renamed["hierarchy"][0]["pageId"] = json!("page-x");
    assert_ne!(handoff_role_basis(&doc, "role"), handoff_role_basis(&renamed, "role"));

    let k1 = compute_envelope_receipt_key("w1", "e1", "u1", "open", "r1");
    let k2 = compute_envelope_receipt_key("w1", "e1", "u1", "accept", "r1");
    assert_ne!(k1, k2);
    assert!(is_opaque_task_id("선화 수정 1"));
    assert!(!is_opaque_task_id(" 선화 수정 1"));
    assert!(!is_opaque_task_id("a\\b"));
    assert!(!is_identity_id("선화 수정 1"));
    assert!(is_identity_id("Env_1:a-b.c"));
}

#[test]
fn computes_brief_basis_changed_diffs_and_invalidation_key_without_contract_wrapper() {
    let mut doc = sample_doc();
    doc["handoffs"][0]["status"] = json!("ready");
    doc["handoffs"][0]["createdBy"] = json!("owner");
    doc["handoffs"][0]["assignedTo"] = json!("recipient");
    doc["handoffs"][0]["updatedAt"] = json!("2026-09-20T00:00:00.000Z");
    doc["handoffs"][0]["lockedFields"] = json!(["dialogue", "background"]);
    doc["handoffs"][0]["mustShow"] = json!(["컷1", "컷2"]);
    doc["handoffs"][0]["continuityNotes"] = json!(["의상", "조명"]);

    let brief_basis = handoff_brief_basis(&doc, "handoff").expect("brief basis");
    assert_eq!(brief_basis.as_object().unwrap().len(), 10);
    assert_eq!(brief_basis["lockedFields"], json!(["background", "dialogue"]));
    assert_eq!(brief_basis["mustShow"], json!(["컷1", "컷2"]));
    for excluded in ["status", "createdBy", "assignedTo", "updatedAt"] {
        assert!(brief_basis.get(excluded).is_none(), "must exclude {excluded}");
    }
    assert!(handoff_brief_basis(&doc, "missing").is_none());

    // 표시명·계층 제목·정렬 순서·역할/잠금필드 배열 순서·브리프 메타 변경은 무효화 대상이 아니다.
    let mut cosmetic = doc.clone();
    cosmetic["roleAssignments"][0]["displayName"] = json!("새 이름");
    cosmetic["roleAssignments"][0]["roles"] = json!(["color", "lineart"]);
    cosmetic["hierarchy"][0]["title"] = json!("새 제목");
    cosmetic["hierarchy"][0]["order"] = json!(99);
    cosmetic["handoffs"][0]["status"] = json!("accepted");
    cosmetic["handoffs"][0]["createdBy"] = json!("other");
    cosmetic["handoffs"][0]["assignedTo"] = json!("other-2");
    cosmetic["handoffs"][0]["updatedAt"] = json!("2026-09-21T00:00:00.000Z");
    cosmetic["handoffs"][0]["lockedFields"] = json!(["background", "dialogue"]);
    // next에만 새로 추가된 역할/브리프는 기존 봉투를 무효화하지 않는다.
    cosmetic["roleAssignments"].as_array_mut().unwrap().push(json!({
        "id": "role-new", "memberId": "u2", "displayName": "신규", "roles": ["color"], "hierarchyNodeId": null
    }));
    cosmetic["handoffs"].as_array_mut().unwrap().push(json!({
        "id": "handoff-new", "hierarchyNodeId": "scene-1", "fromRole": "lineart", "toRole": "color",
        "scenePurpose": "", "emotionalBeat": "", "mustShow": [], "continuityNotes": [],
        "lockedFields": [], "acceptanceCriteria": ["B"]
    }));
    assert!(handoff_changed_roles(&doc, &cosmetic).is_empty());
    assert!(handoff_changed_briefs(&doc, &cosmetic).is_empty());

    // 역할 memberId/roles/hierarchyNodeId/조상 pageId/삭제 감지.
    let mut role_member = doc.clone();
    role_member["roleAssignments"][0]["memberId"] = json!("other");
    assert_eq!(handoff_changed_roles(&doc, &role_member), vec!["role"]);
    assert_eq!(handoff_changed_roles(&role_member, &doc), vec!["role"]);

    let mut role_roles = doc.clone();
    role_roles["roleAssignments"][0]["roles"] = json!(["lineart"]);
    assert_eq!(handoff_changed_roles(&doc, &role_roles), vec!["role"]);

    let mut role_page = doc.clone();
    role_page["hierarchy"][0]["pageId"] = json!("pageB");
    assert_eq!(handoff_changed_roles(&doc, &role_page), vec!["role"]);

    let mut role_deleted = doc.clone();
    role_deleted["roleAssignments"] = json!([]);
    assert_eq!(handoff_changed_roles(&doc, &role_deleted), vec!["role"]);

    // 브리프 내용·순서(mustShow/continuityNotes/acceptanceCriteria)·역할·노드·삭제 감지.
    let mut brief_purpose = doc.clone();
    brief_purpose["handoffs"][0]["scenePurpose"] = json!("변경된 목적");
    assert_eq!(handoff_changed_briefs(&doc, &brief_purpose), vec!["handoff"]);

    let mut brief_must_order = doc.clone();
    brief_must_order["handoffs"][0]["mustShow"] = json!(["컷2", "컷1"]);
    assert_eq!(handoff_changed_briefs(&doc, &brief_must_order), vec!["handoff"]);

    let mut brief_locked = doc.clone();
    brief_locked["handoffs"][0]["lockedFields"] = json!(["dialogue"]);
    assert_eq!(handoff_changed_briefs(&doc, &brief_locked), vec!["handoff"]);

    let mut brief_criteria = doc.clone();
    brief_criteria["handoffs"][0]["acceptanceCriteria"] = json!(["B"]);
    assert_eq!(handoff_changed_briefs(&doc, &brief_criteria), vec!["handoff"]);

    let mut brief_deleted = doc.clone();
    brief_deleted["handoffs"] = json!([]);
    assert_eq!(handoff_changed_briefs(&doc, &brief_deleted), vec!["handoff"]);

    // 무효화 영수증 정규 스키마(정확히 5개 키) 및 외곽 contract 없는 멱등 키 검증.
    let inv = build_handoff_invalidation_receipt("work-1", "env-1", 7);
    assert_eq!(inv.as_object().unwrap().len(), 5);
    assert_eq!(
        inv,
        json!({
            "contract": "studio-handoff-envelope-invalidated-v1",
            "workId": "work-1",
            "envelopeId": "env-1",
            "workspaceRevision": 7,
            "reason": "recipient-or-brief-changed",
        })
    );
    let key = compute_handoff_invalidation_key("actor-1", &inv);
    let expected = canonical_sha256_pg(&json!({
        "invalidation": inv,
        "actorUserId": "actor-1",
    }));
    let with_outer_contract = canonical_sha256_pg(&json!({
        "contract": "studio-handoff-envelope-invalidated-v1",
        "invalidation": inv,
        "actorUserId": "actor-1",
    }));
    assert_eq!(key, expected);
    assert_ne!(key, with_outer_contract);
}
