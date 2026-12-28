#![forbid(unsafe_code)]
//! 일회용 PostgreSQL 17(`TEST_DOMAIN_PG17_DSN`)에서
//! `studio-review-task-completion-v1` / `studio-review-task-completion-invalidated-v1`
//! 영속·멱등 재생·A->B->A 무효화·마이크로초 비교·트랜잭션 롤백·인수인계 봉투 연동 실증 테스트.

use serde_json::{json, Value};

use super::*;
use crate::pg_read::PgReadSettings;
use crate::pg_rw::creator::production_and_workflow as pg_prod;
use crate::pg_rw::studio_project_graph::handoff_envelopes as pg_handoff;
use crate::pg_tls::PgConnectionMode;

fn open_test_pool(dsn: &str) -> PgRwPool {
    PgRwPool::from_settings(&PgReadSettings {
        dsn: dsn.to_string(),
        max_size: 4,
        connection_mode: PgConnectionMode::Direct,
        extra_ca_paths: vec![],
        cert_sha256_pin: None,
    })
    .expect("open disposable PG17 pool")
}

#[allow(clippy::too_many_arguments)]
fn seed_capture_chain(
    pool: &PgRwPool,
    actor: &str,
    work_id: &str,
    project_id: &str,
    artifact_id: &str,
    base_rev_id: &str,
    base_root_hash: &str,
    intent_id: &str,
    source_server_rev: u64,
    sequence: i64,
    snapshot_doc: &Value,
    at: &str,
) -> Value {
    let source_digest = canonical_sha256_pg(snapshot_doc);
    let key = canonical_sha256_pg(&json!({
        "actorUserId": actor,
        "workId": work_id,
        "intentId": intent_id,
    }));
    let review_id = format!("review-{key}");
    let snapshot_id = format!("review-snapshot-{key}");
    let submission_id = format!("review-submission-{key}");
    let checkpoint_id = format!("review-checkpoint-{key}");
    let device_id = "pg17-receipt-test";
    let previews = json!([{ "ordinal": 0, "sha256": "f".repeat(64) }]);
    let intent = json!({
        "intentId": intent_id,
        "workId": work_id,
        "projectId": project_id,
        "artifactId": artifact_id,
        "expectedHeadRevisionId": base_rev_id,
        "expectedHeadRootGraphHash": base_root_hash,
        "sourceServerRevision": source_server_rev,
        "pageCount": 1,
        "sourceContentDigest": source_digest,
        "deviceId": device_id,
        "createdAt": at,
    });
    let complete = json!({ "intent": intent, "pages": previews });
    let payload = json!({
        "intent": intent,
        "previews": previews,
        "sourceSnapshot": snapshot_doc,
    });
    let cmd_id = format!("review-capture-{key}");
    let operation = json!({
        "type": "review.snapshot-create",
        "commandId": cmd_id,
        "payload": payload,
    });
    let pin = json!({
        "schemaVersion": 1,
        "workId": work_id,
        "projectId": project_id,
        "artifactId": artifact_id,
        "reviewId": review_id,
        "revisionId": snapshot_id,
        "rootGraphHash": source_digest,
    });
    let receipt_resp = json!({
        "status": "completed",
        "fingerprint": canonical_sha256_pg(&intent),
        "subject": pin,
    });
    let payload_hash = canonical_sha256_pg(&payload);
    let request_hash = canonical_sha256_pg(&complete);
    let (aid, actor_s, cp_id, sub_id, snap_id, rev_id, base_id, src_d, key_s, req_h, pay_h, at_s) = (
        artifact_id.to_string(),
        actor.to_string(),
        checkpoint_id.clone(),
        submission_id.clone(),
        snapshot_id.clone(),
        review_id.clone(),
        base_rev_id.to_string(),
        source_digest.clone(),
        key.clone(),
        request_hash.clone(),
        payload_hash.clone(),
        at.to_string(),
    );
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            for (rid, kind) in [
                (&cp_id, "checkpoint"),
                (&sub_id, "submission"),
                (&snap_id, "review-snapshot"),
            ] {
                tx.execute(
                    r#"INSERT INTO studio_revision (id, "artifactId", kind, "rootGraphHash", "operationFirst", "operationLast", "createdBy", "deviceId", "createdAt") VALUES ($1::text, $2::text, $3::text, $4::text, $5::bigint, $5::bigint, $6::text, $7::text, $8::text::timestamptz)"#,
                    &[rid, &aid, &kind, &src_d, &sequence, &actor_s, &device_id, &at_s],
                )
                .await
                .map_err(map_graph_pg_error)?;
            }
            for (child, parent) in [
                (&cp_id, &base_id),
                (&sub_id, &cp_id),
                (&snap_id, &sub_id),
            ] {
                tx.execute(
                    r#"INSERT INTO studio_revision_parent ("revisionId", ordinal, "parentRevisionId") VALUES ($1::text, 0, $2::text)"#,
                    &[child, parent],
                )
                .await
                .map_err(map_graph_pg_error)?;
            }
            tx.execute(
                r#"INSERT INTO studio_operation ("artifactId", sequence, "commandId", "commandType", "baseRevisionId", "resultRevisionId", "actorUserId", "deviceId", "payloadHash", operation, scope, "issuedAt", "createdAt") VALUES ($1::text, $2::bigint, $3::text, 'review.snapshot-create', $4::text, $5::text, $6::text, $7::text, $8::text, $9::jsonb, '{}'::jsonb, $10::text::timestamptz, $10::text::timestamptz)"#,
                &[&aid, &sequence, &cmd_id, &base_id, &snap_id, &actor_s, &device_id, &pay_h, &operation, &at_s],
            )
            .await
            .map_err(map_graph_pg_error)?;
            tx.execute(
                r#"INSERT INTO studio_review (id, "artifactId", "revisionId", "requestedBy", title, status, "createdAt", "updatedAt") VALUES ($1::text, $2::text, $3::text, $4::text, 'PG17 검수', 'open', $5::text::timestamptz, $5::text::timestamptz)"#,
                &[&rev_id, &aid, &snap_id, &actor_s, &at_s],
            )
            .await
            .map_err(map_graph_pg_error)?;
            tx.execute(
                r#"INSERT INTO studio_review_reviewer ("reviewId", "reviewerUserId", "createdAt") VALUES ($1::text, $2::text, $3::text::timestamptz)"#,
                &[&rev_id, &actor_s, &at_s],
            )
            .await
            .map_err(map_graph_pg_error)?;
            tx.execute(
                r#"INSERT INTO studio_mutation_receipt ("artifactId", "actorUserId", "idempotencyKeyHash", "requestHash", "resultRevisionId", response, "createdAt") VALUES ($1::text, $2::text, $3::text, $4::text, $5::text, $6::jsonb, $7::text::timestamptz)"#,
                &[&aid, &actor_s, &key_s, &req_h, &snap_id, &receipt_resp, &at_s],
            )
            .await
            .map_err(map_graph_pg_error)?;
            Ok(json!({ "pin": pin, "submissionId": sub_id }))
        })
    })
    .expect("seed capture chain")
}

#[test]
#[ignore = "requires a disposable TEST_DOMAIN_PG17_DSN database"]
fn verifies_durable_completion_replay_invalidation_and_rollback_on_pg17() {
    let dsn = std::env::var("TEST_DOMAIN_PG17_DSN").expect("TEST_DOMAIN_PG17_DSN");
    let pool = open_test_pool(&dsn);
    let (owner, editor, viewer) = ("owner-rc", "editor-rc", "viewer-rc");
    let (work_id, proj_id, art_id) = ("work-rc", "proj-rc", "art-rc");
    let base_rev = "base-rev-rc";
    let base_hash = "1".repeat(64);
    let base_hash_seed = base_hash.clone();
    let task_id = "선화 수정 1";
    let at = "2026-09-20T00:00:00.000001Z";

    pool.with_rw_tx(|tx| {
        Box::pin(async move {
            for (id, name) in [(owner, "오너"), (editor, "편집자"), (viewer, "열람자")] {
                tx.execute(
                    r#"INSERT INTO "user" (id, name, status, role) VALUES ($1::text, $2::text, 'active', 'user')"#,
                    &[&id, &name],
                )
                .await
                .map_err(map_graph_pg_error)?;
            }
            tx.execute(
                r#"INSERT INTO creator_work (id, "userId", title, revision) VALUES ($1::text, $2::text, '검수 테스트 작품', 5)"#,
                &[&work_id, &owner],
            )
            .await
            .map_err(map_graph_pg_error)?;
            for (uid, role) in [(editor, "editor"), (viewer, "viewer")] {
                tx.execute(
                    r#"INSERT INTO creator_work_collaborator ("workId", "userId", role, status, "invitationId", "respondedAt") VALUES ($1::text, $2::text, $3::text, 'active', $4::text, now())"#,
                    &[&work_id, &uid, &role, &format!("inv-{uid}")],
                )
                .await
                .map_err(map_graph_pg_error)?;
            }
            tx.execute(
                r#"INSERT INTO studio_project_graph (id, "workId", "schemaVersion", "authorityVersion", "ownerUserId") VALUES ($1::text, $2::text, 3, 'project-graph-v3', $3::text)"#,
                &[&proj_id, &work_id, &owner],
            )
            .await
            .map_err(map_graph_pg_error)?;
            tx.execute(
                r#"INSERT INTO studio_artifact (id, "projectId", kind, title, scope, "headRevisionId", "ownerWorkspaceId") VALUES ($1::text, $2::text, 'canvas-2d', '원고', jsonb_build_object('projectId', $2::text), $3::text, 'ws-1')"#,
                &[&art_id, &proj_id, &base_rev],
            )
            .await
            .map_err(map_graph_pg_error)?;
            tx.execute(
                r#"INSERT INTO studio_revision (id, "artifactId", kind, "rootGraphHash", "createdBy", "deviceId", "createdAt") VALUES ($1::text, $2::text, 'checkpoint', $3::text, $4::text, 'seed', $5::text::timestamptz)"#,
                &[&base_rev, &art_id, &base_hash_seed, &owner, &at],
            )
            .await
            .map_err(map_graph_pg_error)?;
            Ok(Value::Null)
        })
    })
    .expect("seed base rows");

    let orig = seed_capture_chain(
        &pool, owner, work_id, proj_id, art_id, base_rev, &base_hash, "intent-orig", 4, 1,
        &json!({ "page": 1, "rev": "a" }), at,
    );
    let repl = seed_capture_chain(
        &pool, owner, work_id, proj_id, art_id, base_rev, &base_hash, "intent-repl", 5, 2,
        &json!({ "page": 1, "rev": "b" }), at,
    );
    let orig_pin = orig["pin"].clone();
    let repl_sub = repl["submissionId"].as_str().unwrap().to_string();
    let comment_id = "comment-rc";
    {
        let (cid, rid, aid, rev_id, res_sub, ed, at_s) = (
            comment_id.to_string(),
            orig_pin["reviewId"].as_str().unwrap().to_string(),
            art_id.to_string(),
            orig_pin["revisionId"].as_str().unwrap().to_string(),
            repl_sub,
            editor.to_string(),
            at.to_string(),
        );
        pool.with_rw_tx(move |tx| {
            Box::pin(async move {
                tx.execute(
                    r#"INSERT INTO studio_review_comment (id, "reviewId", "authorUserId", anchor, body, severity, status, "resolutionRevisionId", "resolvedBy", "createdAt", "updatedAt") VALUES ($1::text, $2::text, $3::text, jsonb_build_object('artifactId', $4::text, 'revisionId', $5::text, 'scope', 'page', 'kind', 'point'), '소매 방향 수정', 'required', 'resolved', $6::text, $3::text, $7::text::timestamptz, $7::text::timestamptz)"#,
                    &[&cid, &rid, &ed, &aid, &rev_id, &res_sub, &at_s],
                )
                .await
                .map_err(map_graph_pg_error)?;
                Ok(Value::Null)
            })
        })
        .expect("seed resolved comment");
    }

    let doc = json!({
        "schemaVersion": 3, "revision": 0, "scopeKey": format!("work:{work_id}"),
        "title": "검수 작품", "updatedAt": at,
        "tasks": [
            { "id": task_id, "title": "선화 보정", "owner": "", "due": "2026-09-20", "progress": 50,
              "status": "doing", "stage": "lineart", "priority": "normal", "role": Value::Null,
              "hierarchyNodeId": "ep-1", "dependencyIds": [], "assigneeIds": [], "reviewerIds": [],
              "blockedReason": "", "reviewRef": { "subject": orig_pin, "commentId": comment_id, "handoffId": "handoff-1" } },
            { "id": "other-task", "title": "무관 작업", "owner": "", "due": "2026-09-20", "progress": 0,
              "status": "todo", "stage": "lineart", "priority": "normal", "role": Value::Null,
              "hierarchyNodeId": "ep-1", "dependencyIds": [], "assigneeIds": [], "reviewerIds": [],
              "blockedReason": "" }
        ],
        "reviews": [],
        "hierarchy": [{ "id": "ep-1", "kind": "episode", "parentId": Value::Null, "title": "1화", "order": 0, "pageId": Value::Null }],
        "roleAssignments": [],
        "handoffs": [{ "id": "handoff-1", "hierarchyNodeId": "ep-1", "fromRole": "story", "toRole": "lineart",
            "status": "ready", "scenePurpose": "", "emotionalBeat": "", "mustShow": [], "continuityNotes": [],
            "lockedFields": [], "acceptanceCriteria": ["방향 교정", "소매 유지"], "createdBy": "", "assignedTo": "", "updatedAt": at }],
        "versions": [], "slides": [], "members": [], "inviteToken": Value::Null,
    });
    let ws1 = pg_prod::save_production_workspace(&pool, owner, work_id, 0, doc.clone()).expect("save ws1");
    assert_eq!(ws1["revision"], json!(1));

    // 권한 실패: viewer 403, 없는 작품 404.
    assert!(matches!(read_review_task_completion(&pool, viewer, work_id, task_id), Err(PgRwError::Conflict { code: Some(ref c), .. }) if c == "studio_review_task_completion_forbidden"));
    assert!(matches!(read_review_task_completion(&pool, owner, "missing-work", task_id), Err(PgRwError::Conflict { code: Some(ref c), .. }) if c == "studio_review_task_completion_not-found"));

    // editor 조회 -> evidence null, 실제 commentBody / replacement 확인.
    let ctx = read_review_task_completion(&pool, editor, work_id, task_id).expect("editor read");
    assert_eq!(ctx["commentBody"], json!("소매 방향 수정"));
    assert_eq!(ctx["replacement"], repl["pin"]);
    assert_eq!(ctx["evidence"], Value::Null);
    let input = ReviewTaskCompletionInput {
        request_id: "req-complete-1".into(),
        base_revision: ctx["baseRevision"].as_i64().unwrap() as i32,
        proof_digest: ctx["proofDigest"].as_str().unwrap().to_string(),
        confirmed_criteria: vec!["방향 교정".into(), "소매 유지".into()],
    };

    // 완료 트랜잭션 실패 시 workspace가 롤백되는지 검증(일회성 거부 트리거).
    pool.with_rw_tx(|tx| {
        Box::pin(async move {
            tx.batch_execute(
                r#"CREATE OR REPLACE FUNCTION test_fail_receipt_insert() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.response->>'contract' = 'studio-review-task-completion-v1' THEN RAISE EXCEPTION 'simulated receipt failure'; END IF; RETURN NEW; END; $$; CREATE TRIGGER test_fail_receipt_insert_trg BEFORE INSERT ON studio_mutation_receipt FOR EACH ROW EXECUTE FUNCTION test_fail_receipt_insert();"#,
            ).await.map_err(map_graph_pg_error)?;
            Ok(Value::Null)
        })
    }).expect("install fail trigger");
    assert!(complete_review_task(&pool, editor, work_id, task_id, input.clone()).is_err());
    let after_rollback = pg_prod::get_production_workspace(&pool, owner, work_id).unwrap().unwrap();
    assert_eq!(after_rollback["revision"], json!(1), "workspace update must roll back with receipt insert");
    pool.with_rw_tx(|tx| {
        Box::pin(async move {
            tx.batch_execute("DROP TRIGGER test_fail_receipt_insert_trg ON studio_mutation_receipt; DROP FUNCTION test_fail_receipt_insert();")
                .await.map_err(map_graph_pg_error)?;
            Ok(Value::Null)
        })
    }).expect("remove fail trigger");

    // 정상 완료 + 멱등 재생 + 충돌(idempotency) + handoff_envelopes 연동.
    let done = complete_review_task(&pool, editor, work_id, task_id, input.clone()).expect("complete ok");
    assert_eq!(done["baseRevision"], json!(2));
    assert_eq!(done["evidence"]["current"], json!(true));
    assert_eq!(done["evidence"]["receipt"]["contract"], json!(REVIEW_COMPLETION_CONTRACT));
    assert_eq!(done["evidence"]["receipt"]["completedBy"], json!(editor));
    let ws2 = pg_prod::get_production_workspace(&pool, owner, work_id).unwrap().unwrap();
    assert_eq!(ws2["document"]["tasks"][0]["status"], json!("done"));
    assert_eq!(ws2["document"]["tasks"][0]["progress"], json!(100));
    assert!(ws2["document"]["tasks"][0].get("completedAt").is_none());
    let replay = complete_review_task(&pool, editor, work_id, task_id, input.clone()).expect("replay ok");
    assert_eq!(replay["evidence"], done["evidence"]);
    assert_eq!(pg_prod::get_production_workspace(&pool, owner, work_id).unwrap().unwrap()["revision"], json!(2));
    let mut bad_replay = input.clone();
    bad_replay.confirmed_criteria = vec!["다른 기준".into()];
    assert!(matches!(complete_review_task(&pool, editor, work_id, task_id, bad_replay), Err(PgRwError::Conflict { code: Some(ref c), .. }) if c == "studio_review_task_completion_idempotency"));
    let prepared = pg_handoff::prepare_handoff_envelope(&pool, owner, work_id, task_id).expect("handoff reads completion receipt");
    assert_eq!(prepared["completionFingerprint"], json!(canonical_sha256_pg(&done["evidence"]["receipt"])));

    // 무관한 수정은 유지, A -> B -> A 기준 변경은 무효화 영수증 2건 적재 후 영구 무효화.
    let mut unrelated = ws2["document"].clone();
    unrelated["title"] = json!("제목 변경");
    unrelated["tasks"][1]["title"] = json!("무관 작업 수정");
    pg_prod::save_production_workspace(&pool, owner, work_id, 2, unrelated.clone()).expect("unrelated save");
    assert_eq!(read_review_task_completion(&pool, editor, work_id, task_id).unwrap()["evidence"]["current"], json!(true));
    let mut doc_b = unrelated.clone();
    doc_b["handoffs"][0]["acceptanceCriteria"] = json!(["바뀐 기준"]);
    // 무효화 영수증 기록 실패 시 작업공간 저장도 함께 롤백되는지 검증한다.
    pool.with_rw_tx(|tx| {
        Box::pin(async move {
            tx.batch_execute(
                r#"CREATE OR REPLACE FUNCTION test_fail_inv_insert() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.response->>'contract' = 'studio-review-task-completion-invalidated-v1' THEN RAISE EXCEPTION 'simulated invalidation failure'; END IF; RETURN NEW; END; $$; CREATE TRIGGER test_fail_inv_insert_trg BEFORE INSERT ON studio_mutation_receipt FOR EACH ROW EXECUTE FUNCTION test_fail_inv_insert();"#,
            ).await.map_err(map_graph_pg_error)?;
            Ok(Value::Null)
        })
    }).expect("install fail invalidation trigger");
    assert!(pg_prod::save_production_workspace(&pool, owner, work_id, 3, doc_b.clone()).is_err());
    assert_eq!(pg_prod::get_production_workspace(&pool, owner, work_id).unwrap().unwrap()["revision"], json!(3));
    pool.with_rw_tx(|tx| {
        Box::pin(async move {
            tx.batch_execute("DROP TRIGGER test_fail_inv_insert_trg ON studio_mutation_receipt; DROP FUNCTION test_fail_inv_insert();")
                .await.map_err(map_graph_pg_error)?;
            Ok(Value::Null)
        })
    }).expect("remove fail invalidation trigger");
    pg_prod::save_production_workspace(&pool, owner, work_id, 3, doc_b).expect("save B");
    let mut doc_a = unrelated;
    doc_a["handoffs"][0]["acceptanceCriteria"] = json!(["방향 교정", "소매 유지"]);
    pg_prod::save_production_workspace(&pool, owner, work_id, 4, doc_a).expect("save A again");
    assert_eq!(read_review_task_completion(&pool, editor, work_id, task_id).unwrap()["evidence"]["current"], json!(false));
    assert_eq!(complete_review_task(&pool, editor, work_id, task_id, input).unwrap()["evidence"]["current"], json!(false));

    let inv_count: i64 = pool.with_query_client(|client| {
        Box::pin(async move {
            let rows = client.query(
                r#"SELECT count(*)::bigint FROM studio_mutation_receipt WHERE response->>'contract' = 'studio-review-task-completion-invalidated-v1' AND response->>'workId' = 'work-rc'"#,
                &[],
            ).await.map_err(map_graph_pg_error)?;
            rows[0].try_get(0).map_err(decode_err)
        })
    }).expect("count invalidation receipts");
    assert_eq!(inv_count, 2);

    // 마이크로초 단위 변경 시 evidence.current == false 확인 후 재완료 가능.
    let fresh = read_review_task_completion(&pool, editor, work_id, task_id).unwrap();
    let re_done = complete_review_task(&pool, editor, work_id, task_id, ReviewTaskCompletionInput {
        request_id: "req-complete-2".into(),
        base_revision: fresh["baseRevision"].as_i64().unwrap() as i32,
        proof_digest: fresh["proofDigest"].as_str().unwrap().to_string(),
        confirmed_criteria: vec!["방향 교정".into(), "소매 유지".into()],
    }).expect("re-complete ok");
    assert_eq!(re_done["evidence"]["current"], json!(true));
    pool.with_rw_tx(|tx| {
        Box::pin(async move {
            tx.execute(r#"UPDATE studio_review_comment SET "updatedAt" = "updatedAt" + interval '1 microsecond' WHERE id = 'comment-rc'"#, &[])
                .await.map_err(map_graph_pg_error)?;
            Ok(Value::Null)
        })
    }).expect("bump comment 1us");
    assert_eq!(read_review_task_completion(&pool, editor, work_id, task_id).unwrap()["evidence"]["current"], json!(false));
}
