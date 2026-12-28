#![forbid(unsafe_code)]
//! 제작 작업공간 쓰기 권한 경계(`protected_production_operation`), 검수 참조 무결성
//! (`validate_studio_production_review_changes_tx`), 인수인계 봉투 무효화 영수증 기록 헬퍼.
//!
//! - NestJS `studio-production.repository-contract.ts`, `studio-production-review-reference.ts`,
//!   `studio-handoff-receipt-query.ts`와 1:1 동치다.

use std::collections::{BTreeSet, HashMap, HashSet};

use deadpool_postgres::Transaction;
use serde_json::{json, Value};

use crate::pg_rw::creator::review_task_completion_invalidation::INSERT_INVALIDATION_RECEIPT_SQL;
use crate::pg_rw::studio_project_graph::handoff_envelope_basis::{
    build_handoff_invalidation_receipt, compute_handoff_invalidation_key, handoff_changed_briefs,
    handoff_changed_roles, is_identity_id, is_sha256_hex_lower, parse_envelope,
    parse_hierarchy_nodes, role_assignment_covers_task, HierarchyTuple,
};
use crate::pg_rw::studio_project_graph::{decode_err, map_graph_pg_error};
use crate::pg_rw::PgRwError;
use crate::storage_graph::canonicalize_json;

pub(crate) const REVIEW_REF_INVALID_CODE: &str = "studio_production_review_reference_invalid";
pub(crate) const REVIEW_ASSIGNEES_INVALID_CODE: &str = "studio_production_review_assignees_invalid";
pub(crate) const REVIEW_REF_INVALID_MSG: &str =
    "검수 의견의 작품과 고정 버전을 확인할 수 없어요. 검수 기록을 다시 확인해 주세요.";
pub(crate) const REVIEW_ASSIGNEES_INVALID_MSG: &str =
    "검수 담당자의 현재 편집 권한과 제작 역할 범위를 확인해 주세요.";

const MSG_MANAGE_ROLES: &str = "제작 역할과 팀 범위를 변경할 권한이 없어요.";
const MSG_APPROVE: &str = "승인 단계 또는 승인 필수 검수를 변경할 권한이 없어요.";
const MSG_PUBLISH: &str = "게시 준비 단계를 변경할 권한이 없어요.";

pub(super) const SELECT_AFFECTED_HANDOFF_ENVELOPES_SQL: &str = r#"SELECT receipt.response FROM studio_mutation_receipt receipt JOIN studio_artifact artifact ON artifact.id = receipt."artifactId" JOIN studio_project_graph project ON project.id = artifact."projectId" WHERE project."workId" = $1::text AND receipt.response->>'contract' = 'studio-handoff-envelope-v1' AND (receipt.response->'envelope'->'recipient'->>'roleAssignmentId' = ANY($2::text[]) OR receipt.response->'envelope'->'brief'->>'id' = ANY($3::text[]))"#;
pub(super) const LOCK_REVIEW_REF_COMMENT_FOR_SHARE_SQL: &str = r#"SELECT c."id"::text FROM public."studio_review_comment" AS c INNER JOIN public."studio_review" AS r ON c."reviewId" = r."id" INNER JOIN public."studio_revision" AS rev ON r."revisionId" = rev."id" AND r."artifactId" = rev."artifactId" INNER JOIN public."studio_artifact" AS a ON rev."artifactId" = a."id" INNER JOIN public."studio_project_graph" AS p ON a."projectId" = p."id" WHERE p."workId" = $1::text AND p."id" = $2::text AND a."id" = $3::text AND r."id" = $4::text AND rev."id" = $5::text AND rev."kind" = 'review-snapshot' AND rev."rootGraphHash" = $6::text AND c."id" = $7::text AND c."anchor"->>'artifactId' = $3::text AND c."anchor"->>'revisionId' = $5::text LIMIT 1 FOR SHARE OF c, r, rev, a, p"#;
pub(super) const LOCK_REVIEW_COMMENT_ASSIGNEES_FOR_SHARE_SQL: &str = r#"SELECT "assigneeUserId"::text FROM public."studio_review_comment_assignee" WHERE "commentId" = $1::text FOR SHARE"#;
pub(super) const LOCK_ELIGIBLE_EDITORS_FOR_SHARE_SQL: &str = r#"SELECT "userId"::text FROM public."creator_work_collaborator" WHERE "workId" = $1::text AND "status" = 'active' AND "role" IN ('admin', 'editor') FOR SHARE"#;

pub(crate) fn review_ref_error(code: &'static str) -> PgRwError {
    let message = if code == REVIEW_ASSIGNEES_INVALID_CODE {
        REVIEW_ASSIGNEES_INVALID_MSG
    } else {
        REVIEW_REF_INVALID_MSG
    };
    PgRwError::Conflict {
        code: Some(code.to_string()),
        message: message.to_string(),
        details: None,
    }
}

fn parse_task_stages(doc: &Value) -> Option<HashMap<&str, &str>> {
    let arr = doc.get("tasks")?.as_array()?;
    let mut map = HashMap::with_capacity(arr.len());
    for task in arr {
        let obj = task.as_object()?;
        let id = obj.get("id").and_then(Value::as_str).filter(|s| !s.is_empty())?;
        let stage = obj.get("stage").and_then(Value::as_str).filter(|s| !s.is_empty())?;
        if map.insert(id, stage).is_some() {
            return None;
        }
    }
    Some(map)
}

fn parse_review_states(doc: &Value) -> Option<HashMap<&str, (bool, &str)>> {
    let arr = doc.get("reviews")?.as_array()?;
    let mut map = HashMap::with_capacity(arr.len());
    for review in arr {
        let obj = review.as_object()?;
        let id = obj.get("id").and_then(Value::as_str).filter(|s| !s.is_empty())?;
        let req = obj.get("approvalRequired").and_then(Value::as_bool)?;
        let st = obj
            .get("status")
            .and_then(Value::as_str)
            .filter(|s| matches!(*s, "open" | "resolved"))?;
        if map.insert(id, (req, st)).is_some() {
            return None;
        }
    }
    Some(map)
}

/// 비관리자(`manageMembers == false`) 편집자가 역할·승인·게시 경계를 건드리는지 엄격 검사한다.
/// 누락/비정상 타입/중복 ID가 하나라도 있으면 fail-closed로 차단 메시지를 반환한다.
pub(crate) fn protected_production_operation(current: &Value, next: &Value) -> Option<&'static str> {
    if !current.get("roleAssignments").is_some_and(Value::is_array)
        || !next.get("roleAssignments").is_some_and(Value::is_array)
        || !current.get("members").is_some_and(Value::is_array)
        || !next.get("members").is_some_and(Value::is_array)
        || current.get("roleAssignments") != next.get("roleAssignments")
        || current.get("members") != next.get("members")
    {
        return Some(MSG_MANAGE_ROLES);
    }
    let (Some(cur_tasks), Some(next_tasks)) = (parse_task_stages(current), parse_task_stages(next))
    else {
        return Some(MSG_APPROVE);
    };
    for (&id, &stage) in &next_tasks {
        let prev = cur_tasks.get(id).copied();
        if prev == Some(stage) {
            continue;
        }
        if prev == Some("publishing") || stage == "publishing" {
            return Some(MSG_PUBLISH);
        }
        if prev == Some("approved") || stage == "approved" {
            return Some(MSG_APPROVE);
        }
    }
    for (&id, &stage) in &cur_tasks {
        if !next_tasks.contains_key(id) {
            if stage == "publishing" {
                return Some(MSG_PUBLISH);
            }
            if stage == "approved" {
                return Some(MSG_APPROVE);
            }
        }
    }
    let (Some(cur_reviews), Some(next_reviews)) =
        (parse_review_states(current), parse_review_states(next))
    else {
        return Some(MSG_APPROVE);
    };
    for (&id, &(req, st)) in &next_reviews {
        let changed = match cur_reviews.get(id) {
            None => req && st == "resolved",
            Some(&(prev_req, prev_st)) => {
                (prev_st != st || prev_req != req) && (prev_req || req)
            }
        };
        if changed {
            return Some(MSG_APPROVE);
        }
    }
    if cur_reviews
        .iter()
        .any(|(id, (req, _))| *req && !next_reviews.contains_key(id))
    {
        return Some(MSG_APPROVE);
    }
    None
}

/// `tasks[]` 및 `versions[].tasks[]`의 모든 `reviewRef.subject.workId`가 대상 작품과 일치하는지 검증한다.
pub(crate) fn check_review_ref_work_ids(work_id: &str, document: &Value) -> Result<(), PgRwError> {
    if let Some(tasks) = document.get("tasks").and_then(Value::as_array) {
        for task in tasks {
            if let Some(rr) = task.get("reviewRef") {
                if rr.pointer("/subject/workId").and_then(Value::as_str) != Some(work_id) {
                    return Err(review_ref_error(REVIEW_REF_INVALID_CODE));
                }
            }
        }
    }
    if let Some(versions) = document.get("versions").and_then(Value::as_array) {
        for version in versions {
            if let Some(v_tasks) = version.get("tasks").and_then(Value::as_array) {
                for task in v_tasks {
                    if let Some(rr) = task.get("reviewRef") {
                        if rr.pointer("/subject/workId").and_then(Value::as_str) != Some(work_id) {
                            return Err(review_ref_error(REVIEW_REF_INVALID_CODE));
                        }
                    }
                }
            }
        }
    }
    Ok(())
}

fn reference_identity(reference: &Value) -> String {
    let val = json!({
        "subject": reference.get("subject").cloned().unwrap_or(Value::Null),
        "commentId": reference.get("commentId").cloned().unwrap_or(Value::Null),
    });
    serde_json::to_string(&canonicalize_json(&val)).unwrap_or_default()
}

fn role_binding(task: &Value, workspace: &Value, hierarchy: &[HierarchyTuple]) -> String {
    let mut ids: Vec<String> = task
        .get("assigneeIds")
        .and_then(Value::as_array)
        .map(|arr| {
            arr.iter()
                .filter_map(|v| v.as_str().map(str::to_string))
                .collect()
        })
        .unwrap_or_default();
    ids.sort();
    let task_scope = task.get("hierarchyNodeId").and_then(Value::as_str);
    let role_assignments = workspace.get("roleAssignments").and_then(Value::as_array);
    let roles: Vec<Value> = ids
        .into_iter()
        .map(|id| {
            let found = role_assignments.and_then(|arr| {
                arr.iter()
                    .find(|item| item.get("id").and_then(Value::as_str) == Some(id.as_str()))
            });
            match found {
                Some(role) => {
                    let role_scope = role.get("hierarchyNodeId").and_then(Value::as_str);
                    json!({
                        "id": id,
                        "memberId": role.get("memberId").cloned().unwrap_or(Value::Null),
                        "scope": role_scope,
                        "covers": role_assignment_covers_task(task_scope, role_scope, hierarchy),
                    })
                }
                None => json!({ "id": id, "missing": true }),
            }
        })
        .collect();
    let val = json!({ "taskScope": task_scope, "roles": roles });
    serde_json::to_string(&canonicalize_json(&val)).unwrap_or_default()
}

fn parse_ref_pin_fields(reference: &Value) -> Option<(&str, &str, &str, &str, &str, &str, &str)> {
    let sub = reference.get("subject")?.as_object()?;
    if sub.get("schemaVersion").and_then(Value::as_u64) != Some(1) {
        return None;
    }
    let work_id = sub.get("workId").and_then(Value::as_str).filter(|s| is_identity_id(s))?;
    let project_id = sub.get("projectId").and_then(Value::as_str).filter(|s| is_identity_id(s))?;
    let artifact_id = sub.get("artifactId").and_then(Value::as_str).filter(|s| is_identity_id(s))?;
    let review_id = sub.get("reviewId").and_then(Value::as_str).filter(|s| is_identity_id(s))?;
    let revision_id = sub.get("revisionId").and_then(Value::as_str).filter(|s| is_identity_id(s))?;
    let root_hash = sub
        .get("rootGraphHash")
        .and_then(Value::as_str)
        .filter(|s| is_sha256_hex_lower(s))?;
    let comment_id = reference
        .get("commentId")
        .and_then(Value::as_str)
        .filter(|s| is_identity_id(s))?;
    Some((work_id, project_id, artifact_id, review_id, revision_id, root_hash, comment_id))
}

fn iter_version_tasks(doc: &Value) -> impl Iterator<Item = &Value> {
    doc.get("versions")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(|v| v.get("tasks").and_then(Value::as_array))
        .flatten()
}

/// `validateStudioProductionReviewChanges` 동치: 신규/변경된 검수 참조와 담당자 역할 범위를 잠금 트랜잭션 안에서 검증한다.
pub(crate) async fn validate_studio_production_review_changes_tx(
    tx: &Transaction<'_>,
    work_id: &str,
    owner_user_id: &str,
    current_doc: &Value,
    next_doc: &Value,
) -> Result<(), PgRwError> {
    let cur_tasks = current_doc.get("tasks").and_then(Value::as_array);
    let next_tasks = next_doc.get("tasks").and_then(Value::as_array);
    let cur_hierarchy = parse_hierarchy_nodes(current_doc).unwrap_or_default();
    let next_hierarchy = parse_hierarchy_nodes(next_doc)
        .ok_or_else(|| review_ref_error(REVIEW_REF_INVALID_CODE))?;

    let mut known = BTreeSet::new();
    for task in cur_tasks
        .into_iter()
        .flatten()
        .chain(iter_version_tasks(current_doc))
    {
        if let Some(rr) = task.get("reviewRef").filter(|v| !v.is_null()) {
            known.insert(reference_identity(rr));
        }
    }
    let prev_tasks: HashMap<&str, &Value> = cur_tasks
        .into_iter()
        .flatten()
        .filter_map(|t| Some((t.get("id")?.as_str()?, t)))
        .collect();

    let mut assignments: Vec<(&Value, &Value)> = Vec::new();
    let mut references: HashMap<String, &Value> = HashMap::new();
    for task in next_tasks.into_iter().flatten() {
        let Some(rr) = task.get("reviewRef") else {
            continue;
        };
        if rr.is_null() {
            return Err(review_ref_error(REVIEW_REF_INVALID_CODE));
        }
        let prev = task
            .get("id")
            .and_then(Value::as_str)
            .and_then(|id| prev_tasks.get(id).copied());
        let changed = match prev {
            None => true,
            Some(p) => match p.get("reviewRef").filter(|v| !v.is_null()) {
                None => true,
                Some(prev_rr) => {
                    canonicalize_json(prev_rr) != canonicalize_json(rr)
                        || role_binding(p, current_doc, &cur_hierarchy)
                            != role_binding(task, next_doc, &next_hierarchy)
                }
            },
        };
        if changed {
            references.insert(reference_identity(rr), rr);
            assignments.push((task, rr));
        }
    }
    for task in iter_version_tasks(next_doc) {
        if let Some(rr) = task.get("reviewRef") {
            if rr.is_null() {
                return Err(review_ref_error(REVIEW_REF_INVALID_CODE));
            }
            let key = reference_identity(rr);
            if !known.contains(&key) {
                references.insert(key, rr);
            }
        }
    }
    if references.is_empty() {
        return Ok(());
    }
    let expected_scope = format!("work:{work_id}");
    let mut assignees_by_ref: HashMap<String, Vec<String>> = HashMap::with_capacity(references.len());
    for (key, rr) in references {
        let Some((ref_wid, project_id, artifact_id, review_id, revision_id, root_hash, comment_id)) =
            parse_ref_pin_fields(rr)
        else {
            return Err(review_ref_error(REVIEW_REF_INVALID_CODE));
        };
        if ref_wid != work_id || next_doc.get("scopeKey").and_then(Value::as_str) != Some(expected_scope.as_str()) {
            return Err(review_ref_error(REVIEW_REF_INVALID_CODE));
        }
        let found = tx
            .query_opt(
                LOCK_REVIEW_REF_COMMENT_FOR_SHARE_SQL,
                &[&work_id, &project_id, &artifact_id, &review_id, &revision_id, &root_hash, &comment_id],
            )
            .await
            .map_err(map_graph_pg_error)?;
        if found.is_none() {
            return Err(review_ref_error(REVIEW_REF_INVALID_CODE));
        }
        let rows = tx
            .query(LOCK_REVIEW_COMMENT_ASSIGNEES_FOR_SHARE_SQL, &[&comment_id])
            .await
            .map_err(map_graph_pg_error)?;
        let mut comment_assignees = Vec::with_capacity(rows.len());
        for row in &rows {
            comment_assignees.push(row.try_get::<_, String>(0).map_err(decode_err)?);
        }
        assignees_by_ref.insert(key, comment_assignees);
    }
    if assignments.is_empty() {
        return Ok(());
    }
    let editor_rows = tx
        .query(LOCK_ELIGIBLE_EDITORS_FOR_SHARE_SQL, &[&work_id])
        .await
        .map_err(map_graph_pg_error)?;
    let mut eligible = HashSet::with_capacity(editor_rows.len() + 1);
    eligible.insert(owner_user_id.to_string());
    for row in &editor_rows {
        eligible.insert(row.try_get::<_, String>(0).map_err(decode_err)?);
    }
    let role_assignments = next_doc.get("roleAssignments").and_then(Value::as_array);
    for (task, rr) in assignments {
        let key = reference_identity(rr);
        let comment_assignees = assignees_by_ref
            .get(&key)
            .ok_or_else(|| review_ref_error(REVIEW_REF_INVALID_CODE))?;
        let task_scope = task.get("hierarchyNodeId").and_then(Value::as_str);
        let assignee_ids = task
            .get("assigneeIds")
            .and_then(Value::as_array)
            .ok_or_else(|| review_ref_error(REVIEW_ASSIGNEES_INVALID_CODE))?;
        let mut task_users = HashSet::with_capacity(assignee_ids.len());
        for role_id_val in assignee_ids {
            let Some(role_id) = role_id_val.as_str() else {
                return Err(review_ref_error(REVIEW_ASSIGNEES_INVALID_CODE));
            };
            let role = role_assignments.and_then(|arr| {
                arr.iter()
                    .find(|item| item.get("id").and_then(Value::as_str) == Some(role_id))
            });
            let Some(member_id) = role
                .and_then(|r| r.get("memberId"))
                .and_then(Value::as_str)
                .filter(|s| !s.is_empty())
            else {
                return Err(review_ref_error(REVIEW_ASSIGNEES_INVALID_CODE));
            };
            let role_scope = role.and_then(|r| r.get("hierarchyNodeId")).and_then(Value::as_str);
            if !eligible.contains(member_id)
                || !role_assignment_covers_task(task_scope, role_scope, &next_hierarchy)
            {
                return Err(review_ref_error(REVIEW_ASSIGNEES_INVALID_CODE));
            }
            task_users.insert(member_id);
        }
        if comment_assignees
            .iter()
            .any(|uid| !eligible.contains(uid.as_str()) || !task_users.contains(uid.as_str()))
        {
            return Err(review_ref_error(REVIEW_ASSIGNEES_INVALID_CODE));
        }
    }
    Ok(())
}

/// 영향받는 `studio-handoff-envelope-v1` 영수증 응답에서 무효화 영수증 튜플 `(artifactId, revisionId, payload)`를 생성한다.
pub(crate) fn build_handoff_invalidations(
    work_id: &str,
    next_revision: i32,
    receipt_responses: &[Value],
) -> Vec<(String, String, Value)> {
    let mut out = Vec::new();
    for response in receipt_responses {
        let Some(envelope) = response.get("envelope") else {
            continue;
        };
        let Some(parts) = parse_envelope(envelope) else {
            continue;
        };
        let invalidation = build_handoff_invalidation_receipt(work_id, &parts.id, next_revision);
        out.push((
            parts.replacement_artifact_id,
            parts.replacement_revision_id,
            invalidation,
        ));
    }
    out
}

/// 역할 배정·계층·인계 브리프가 변경되면 영향받는 `studio-handoff-envelope-v1` 영수증에 대해
/// `studio-handoff-envelope-invalidated-v1` 영수증을 동일 트랜잭션에 적재한다.
pub(crate) async fn record_handoff_invalidations_tx(
    tx: &Transaction<'_>,
    actor_user_id: &str,
    work_id: &str,
    current_doc: &Value,
    next_doc: &Value,
    next_revision: i32,
    now_iso: &str,
) -> Result<usize, PgRwError> {
    let changed_roles = handoff_changed_roles(current_doc, next_doc);
    let changed_briefs = handoff_changed_briefs(current_doc, next_doc);
    if changed_roles.is_empty() && changed_briefs.is_empty() {
        return Ok(0);
    }
    let rows = tx
        .query(
            SELECT_AFFECTED_HANDOFF_ENVELOPES_SQL,
            &[&work_id, &changed_roles, &changed_briefs],
        )
        .await
        .map_err(map_graph_pg_error)?;
    let mut responses = Vec::with_capacity(rows.len());
    for row in &rows {
        responses.push(row.try_get::<_, Value>(0).map_err(decode_err)?);
    }
    let invalidations = build_handoff_invalidations(work_id, next_revision, &responses);
    let count = invalidations.len();
    for (artifact_id, revision_id, inv) in &invalidations {
        let key = compute_handoff_invalidation_key(actor_user_id, inv);
        tx.execute(
            INSERT_INVALIDATION_RECEIPT_SQL,
            &[
                artifact_id,
                &actor_user_id,
                &key,
                &key,
                revision_id,
                inv,
                &now_iso,
            ],
        )
        .await
        .map_err(map_graph_pg_error)?;
    }
    Ok(count)
}

#[cfg(test)]
#[path = "production_guards_tests.rs"]
mod tests;
