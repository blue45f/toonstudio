#![forbid(unsafe_code)]
//! `POST /api/production/projects/:projectId/commands` 40+ 도메인 커맨드 트랜잭션 어댑터.
//!
//! - 낙관적 리비전(`expectedRevision`)과 `upsert-task-batch` 전체 스냅샷 CAS 조건을 검증한다.
//! - `production_project_mutation_receipt`(`fnv1a64:` 지문) 멱등성 및 충돌 검사를 `mutate_project`로 위임한다.
//! - 기존 순수 도메인 실행기(`commands_planning_collab`, `commands_ops_governance`,
//!   `commands_workflow_review`, `project_aggregate`)를 그대로 재사용한다.

use serde_json::{json, Value};

use crate::crypto::{format_iso8601_utc, random_uuid_v4, unix_timestamp_ms};
use crate::pg_rw::{PgRwError, PgRwPool};
use crate::routes::production_collaboration::commands_ops_governance::handle_ops_governance_command;
use crate::routes::production_collaboration::commands_planning_collab::handle_planning_collab_command;
use crate::routes::production_collaboration::ledger::stable_production_fingerprint;
use crate::routes::production_collaboration::project_aggregate::{
    actor_party_id, commit_production_aggregate, evaluate_risk_aggregate, find_by_id, get_arr,
    i64_f, opt_str, str_f,
};
use crate::routes::production_collaboration::projects_and_reviews::{
    has_complete_task_batch_preconditions, matches_task_batch_preconditions,
};

use super::projects::{
    mutate_project, MutateProjectInput, ProductionMutationResponse, ProductionProjectAccess,
};
use super::{
    is_valid_fnv1a64_digest, map_api_error_to_pg_rw, require_actor, require_identity,
    require_receipt_uuid, INVALID_INPUT_MSG, MAX_PROJECT_REVISION,
};

pub const SHARED_TEAM_VIEW_FORBIDDEN_MSG: &str = "팀 보기는 관리자만 변경할 수 있어요.";
pub const UNSUPPORTED_COMMAND_MSG: &str = "지원하지 않는 제작 명령이에요.";

/// `command-metadata.ts` / `apply-production-command.ts` 정본 도메인 커맨드 목록.
pub const DOMAIN_COMMANDS: &[&str] = &[
    "upsert-planning-record",
    "create-planning-snapshot",
    "upsert-commercial-record",
    "configure-workflow",
    "instantiate-workflow",
    "transition-task-batch",
    "configure-collaboration",
    "upsert-episode",
    "upsert-handoff",
    "upsert-clarification",
    "upsert-branch",
    "upsert-merge-request",
    "upsert-deliverable",
    "upsert-submission",
    "resubmit-for-review",
    "submit-task-output",
    "upsert-studio-revision-link",
    "upsert-review-policy",
    "record-review-decision",
    "upsert-task",
    "upsert-task-batch",
    "upsert-episode-operations",
    "upsert-operations-record",
    "apply-automation-execution",
    "apply-schedule-scenario",
    "upsert-change-request",
    "publish-scope-package",
    "amend-scope-package",
    "upsert-contribution",
    "upsert-credit-manifest",
    "upsert-rights-interest",
    "upsert-compensation-plan",
    "upsert-risk",
    "transition-risk",
    "upsert-risk-response",
    "transition-risk-response",
    "suppress-risk-signal",
    "update-risk-policy",
    "evaluate-risks",
    "rebaseline-task",
    "set-board-order",
    "set-project-cover",
];

#[derive(Debug, Clone)]
pub struct ExecuteProjectCommandInput {
    pub actor_user_id: String,
    pub project_id: String,
    pub expected_revision: i64,
    pub mutation_id: String,
    pub command: Value,
    pub request_digest: Option<String>,
}

pub fn is_supported_domain_command(command_type: &str) -> bool {
    DOMAIN_COMMANDS.contains(&command_type)
}

/// 커맨드별 최소 작품 협업 권한(`comment` | `edit` | `manage`)을 산출한다.
pub fn command_capability(cmd: &Value) -> &'static str {
    match str_f(cmd, "type") {
        "submit-task-output" => "edit",
        "record-review-decision" => "comment",
        "upsert-submission" => {
            if matches!(
                cmd.pointer("/submission/status").and_then(Value::as_str),
                Some("in-review" | "changes-requested" | "approved")
            ) {
                "comment"
            } else {
                "edit"
            }
        }
        "transition-risk-response" => {
            if opt_str(cmd, "toStatus") == Some("approved") {
                "manage"
            } else {
                "edit"
            }
        }
        "apply-automation-execution"
        | "configure-workflow"
        | "configure-collaboration"
        | "upsert-review-policy"
        | "publish-scope-package"
        | "amend-scope-package"
        | "upsert-rights-interest"
        | "upsert-compensation-plan" => "manage",
        "upsert-operations-record" => {
            let kind = cmd
                .pointer("/record/kind")
                .and_then(Value::as_str)
                .unwrap_or("");
            if kind == "saved-view"
                && cmd
                    .pointer("/record/value/shared")
                    .and_then(Value::as_bool)
                    == Some(true)
                && cmd
                    .pointer("/record/value/filters/board-kind")
                    .and_then(Value::as_str)
                    == Some("workflow-board")
            {
                return "manage";
            }
            if matches!(
                kind,
                "resource-calendar"
                    | "external-review-access"
                    | "automation-rule"
                    | "notification-policy"
            ) {
                "manage"
            } else {
                "edit"
            }
        }
        "upsert-commercial-record" => {
            let kind = cmd
                .pointer("/record/kind")
                .and_then(Value::as_str)
                .unwrap_or("");
            let status = cmd
                .pointer("/record/value/status")
                .and_then(Value::as_str)
                .unwrap_or("");
            match kind {
                "proposal"
                    if matches!(status, "draft" | "submitted" | "clarification" | "withdrawn") =>
                {
                    "comment"
                }
                "delivery-revision" if matches!(status, "draft" | "submitted") => "comment",
                "invoice" if matches!(status, "draft" | "issued") => "comment",
                "dispute" if matches!(status, "open" | "response") => "comment",
                _ => "manage",
            }
        }
        _ => "edit",
    }
}

/// 감사 이벤트(`production_project_event`)의 대상 종류와 식별자를 추출한다.
pub fn event_target(cmd: &Value) -> (String, String) {
    let cmd_type = str_f(cmd, "type");
    let ptr = |path: &str| {
        cmd.pointer(path)
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_string()
    };
    match cmd_type {
        "upsert-planning-record" => (format!("planning-{}", ptr("/record/kind")), ptr("/record/value/id")),
        "create-planning-snapshot" => ("planning-snapshot".to_string(), ptr("/snapshot/id")),
        "upsert-commercial-record" => {
            (format!("commercial-{}", ptr("/record/kind")), ptr("/record/value/id"))
        }
        "configure-workflow" => ("workflow".to_string(), ptr("/profile/id")),
        "instantiate-workflow" => ("workflow-instance".to_string(), ptr("/instanceId")),
        "transition-task-batch" => (
            "task-transition-batch".to_string(),
            cmd.pointer("/transitions/0/taskId")
                .and_then(Value::as_str)
                .unwrap_or("batch")
                .to_string(),
        ),
        "configure-collaboration" => (
            "collaboration".to_string(),
            cmd.pointer("/charter/id")
                .and_then(Value::as_str)
                .unwrap_or("collaboration-graph")
                .to_string(),
        ),
        "upsert-episode" => ("episode".to_string(), ptr("/episode/id")),
        "upsert-handoff" => ("handoff".to_string(), ptr("/handoff/id")),
        "upsert-clarification" => ("clarification".to_string(), ptr("/clarification/id")),
        "upsert-branch" => ("creative-branch".to_string(), ptr("/branch/id")),
        "upsert-merge-request" => ("merge-request".to_string(), ptr("/mergeRequest/id")),
        "upsert-deliverable" => ("deliverable".to_string(), ptr("/deliverable/id")),
        "upsert-submission" => ("submission".to_string(), ptr("/submission/id")),
        "resubmit-for-review" => ("submission".to_string(), ptr("/previousSubmissionId")),
        "submit-task-output" => ("submission".to_string(), ptr("/submissionId")),
        "upsert-studio-revision-link" => ("studio-revision-link".to_string(), ptr("/link/id")),
        "upsert-review-policy" => ("review-policy".to_string(), ptr("/policy/id")),
        "record-review-decision" => ("review-decision".to_string(), ptr("/decision/id")),
        "upsert-task" => ("task".to_string(), ptr("/task/id")),
        "upsert-task-batch" => (
            "task-batch".to_string(),
            cmd.pointer("/tasks/0/id")
                .and_then(Value::as_str)
                .unwrap_or("task-batch")
                .to_string(),
        ),
        "upsert-episode-operations" => ("episode-operations".to_string(), ptr("/episodeId")),
        "upsert-operations-record" => {
            (format!("operations-{}", ptr("/record/kind")), ptr("/record/value/id"))
        }
        "apply-automation-execution" => (
            "automation-execution".to_string(),
            cmd.pointer("/evaluatedRules/0/id")
                .or_else(|| cmd.pointer("/notifications/0/id"))
                .or_else(|| cmd.pointer("/tasks/0/id"))
                .and_then(Value::as_str)
                .unwrap_or("automation-execution")
                .to_string(),
        ),
        "apply-schedule-scenario" => ("schedule-scenario".to_string(), ptr("/baseline/id")),
        "upsert-change-request" => ("change-request".to_string(), ptr("/request/id")),
        "publish-scope-package" => ("scope-package".to_string(), ptr("/scopePackage/id")),
        "amend-scope-package" => ("scope-package-addendum".to_string(), ptr("/addendumId")),
        "upsert-contribution" => ("contribution".to_string(), ptr("/contribution/id")),
        "upsert-credit-manifest" => ("credit-manifest".to_string(), ptr("/manifest/id")),
        "upsert-rights-interest" => ("rights-interest".to_string(), ptr("/interest/id")),
        "upsert-compensation-plan" => ("compensation-plan".to_string(), ptr("/plan/id")),
        "upsert-risk" => ("risk".to_string(), ptr("/risk/id")),
        "transition-risk" => ("risk".to_string(), ptr("/riskId")),
        "upsert-risk-response" => ("risk-response".to_string(), ptr("/response/id")),
        "transition-risk-response" => ("risk-response".to_string(), ptr("/responseId")),
        "suppress-risk-signal" => ("risk-signal".to_string(), ptr("/signalId")),
        "update-risk-policy" => ("risk-policy".to_string(), ptr("/policy/id")),
        "evaluate-risks" => ("risk-evaluation".to_string(), "project-risks".to_string()),
        "rebaseline-task" => ("task-baseline".to_string(), ptr("/taskId")),
        "set-board-order" => ("board-order".to_string(), "board-order".to_string()),
        "set-project-cover" => ("project-cover".to_string(), "project-cover".to_string()),
        _ => (cmd_type.to_string(), "unknown".to_string()),
    }
}

/// 기존 공유 워크플로 보드를 일반 편집자가 덮어쓰지 못하도록 잠긴 최신 애그리게이트에서 검사한다.
pub fn check_saved_view_manage_guard(
    current: &Value,
    cmd: &Value,
    access: &ProductionProjectAccess,
) -> Result<(), PgRwError> {
    if str_f(cmd, "type") == "upsert-operations-record"
        && cmd.pointer("/record/kind").and_then(Value::as_str) == Some("saved-view")
    {
        if let Some(view_id) = cmd.pointer("/record/value/id").and_then(Value::as_str) {
            let views = get_arr(current, "savedViews");
            let is_shared_workflow = find_by_id(&views, view_id).is_some_and(|view| {
                view.get("shared").and_then(Value::as_bool) == Some(true)
                    && view
                        .pointer("/filters/board-kind")
                        .and_then(Value::as_str)
                        == Some("workflow-board")
            });
            if is_shared_workflow && !access.manage {
                return Err(PgRwError::Forbidden(SHARED_TEAM_VIEW_FORBIDDEN_MSG.to_string()));
            }
        }
    }
    Ok(())
}

pub fn build_command_request_digest(
    expected_revision: i64,
    mutation_id: &str,
    command: &Value,
) -> String {
    stable_production_fingerprint(&json!({
        "expectedRevision": expected_revision,
        "mutationId": mutation_id,
        "command": command,
    }))
}

/// `CoreState`가 필요 없는 기획·협업·운영·거버넌스 커맨드를 직접 실행한다.
pub fn dispatch_planning_and_ops_command(
    agg: &Value,
    cmd: &Value,
    actor_user_id: &str,
    at: &str,
) -> Result<Option<(Value, Option<Value>)>, PgRwError> {
    if let Some(res) =
        handle_planning_collab_command(agg, cmd, actor_user_id).map_err(map_api_error_to_pg_rw)?
    {
        return Ok(Some((res.aggregate, res.derived)));
    }
    if let Some(res) = handle_ops_governance_command(agg, cmd, actor_user_id, at)
        .map_err(map_api_error_to_pg_rw)?
    {
        return Ok(Some((res.aggregate, res.derived)));
    }
    Ok(None)
}

/// 리스크 재평가와 감사 이벤트 커밋을 적용해 `ProductionMutationResponse`를 만든다.
#[allow(clippy::too_many_arguments)]
pub fn apply_risk_and_commit(
    current: &Value,
    cmd: &Value,
    actor_user_id: &str,
    expected_revision: i64,
    has_batch_cas: bool,
    mutated_aggregate: Value,
    mutated_derived: Option<Value>,
    at: &str,
) -> Result<ProductionMutationResponse, PgRwError> {
    let cur_rev = i64_f(current, "revision").unwrap_or(0);
    let commit_expected = if has_batch_cas && expected_revision < cur_rev {
        cur_rev
    } else {
        expected_revision
    };
    let before_digest = stable_production_fingerprint(current);
    let (risk_agg, risk_derived) = evaluate_risk_aggregate(&mutated_aggregate, at);
    let after_digest = stable_production_fingerprint(&risk_agg);
    let (target_type, target_id) = event_target(cmd);
    let actor_party = actor_party_id(current, actor_user_id);
    let committed = commit_production_aggregate(
        current,
        commit_expected,
        actor_party.as_deref(),
        str_f(cmd, "type"),
        &target_type,
        &target_id,
        Some(&before_digest),
        Some(&after_digest),
        at,
        &random_uuid_v4(),
        risk_agg,
    )
    .map_err(map_api_error_to_pg_rw)?;
    let derived = if str_f(cmd, "type") == "evaluate-risks" {
        Some(risk_derived)
    } else {
        mutated_derived
    };
    Ok(ProductionMutationResponse {
        aggregate: committed,
        derived,
    })
}

/// 40+ 도메인 커맨드를 낙관적 리비전·영수증 멱등성·권한 가드가 포함된 PG17 트랜잭션으로 실행한다.
///
/// `dispatch_fn`은 `(locked_current_aggregate, command, access, at_iso)`를 받아
/// `(mutated_aggregate, optional_derived)`를 반환한다. `submit-task-output`처럼 저장소 조회가
/// 필요한 커맨드는 라우트 어댑터가 `CoreState` 기반 클로저를 주입한다.
pub fn execute_project_command<F>(
    pool: &PgRwPool,
    input: ExecuteProjectCommandInput,
    dispatch_fn: F,
) -> Result<ProductionMutationResponse, PgRwError>
where
    F: FnOnce(&Value, &Value, &ProductionProjectAccess, &str) -> Result<(Value, Option<Value>), PgRwError>
        + 'static,
{
    let actor = require_actor(&input.actor_user_id)?;
    let project_id = require_identity(&input.project_id, INVALID_INPUT_MSG)?;
    let mutation_id = require_receipt_uuid(&input.mutation_id, INVALID_INPUT_MSG)?;
    if !(0..=MAX_PROJECT_REVISION).contains(&input.expected_revision) || !input.command.is_object()
    {
        return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
    }
    let cmd_type = str_f(&input.command, "type");
    if !is_supported_domain_command(cmd_type) {
        return Err(PgRwError::BadRequest(UNSUPPORTED_COMMAND_MSG.to_string()));
    }
    let request_digest = match input.request_digest {
        Some(d) => {
            if !is_valid_fnv1a64_digest(&d) {
                return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
            }
            d
        }
        None => build_command_request_digest(input.expected_revision, &mutation_id, &input.command),
    };
    let required_capability = command_capability(&input.command).to_string();
    let has_batch_cas = has_complete_task_batch_preconditions(&input.command);
    let expected_revision = input.expected_revision;
    let cmd_for_cas = input.command.clone();
    let cmd_for_run = input.command;
    let actor_for_run = actor.clone();

    mutate_project(
        pool,
        MutateProjectInput {
            actor_user_id: actor,
            project_id,
            expected_revision,
            mutation_id,
            request_digest,
            required_capability,
        },
        move |current| has_batch_cas && matches_task_batch_preconditions(current, &cmd_for_cas),
        move |current, access| {
            check_saved_view_manage_guard(current, &cmd_for_run, access)?;
            let at = format_iso8601_utc(unix_timestamp_ms());
            let (mutated_agg, derived) = dispatch_fn(current, &cmd_for_run, access, &at)?;
            apply_risk_and_commit(
                current,
                &cmd_for_run,
                &actor_for_run,
                expected_revision,
                has_batch_cas,
                mutated_agg,
                derived,
                &at,
            )
        },
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    fn editor_access() -> ProductionProjectAccess {
        ProductionProjectAccess {
            view: true,
            comment: true,
            edit: true,
            manage: false,
            owner: false,
            role: Some("editor"),
        }
    }

    fn manager_access() -> ProductionProjectAccess {
        ProductionProjectAccess {
            manage: true,
            role: Some("admin"),
            ..editor_access()
        }
    }

    #[test]
    fn command_catalog_capabilities_and_targets_match_contract() {
        assert!(DOMAIN_COMMANDS.len() >= 40);
        assert!(is_supported_domain_command("upsert-task-batch"));
        assert!(is_supported_domain_command("resubmit-for-review"));
        assert!(is_supported_domain_command("submit-task-output"));
        assert!(!is_supported_domain_command("unknown-command"));

        assert_eq!(command_capability(&json!({ "type": "record-review-decision" })), "comment");
        assert_eq!(
            command_capability(&json!({
                "type": "upsert-submission",
                "submission": { "status": "in-review" }
            })),
            "comment"
        );
        assert_eq!(
            command_capability(&json!({
                "type": "upsert-submission",
                "submission": { "status": "draft" }
            })),
            "edit"
        );
        assert_eq!(
            command_capability(&json!({
                "type": "transition-risk-response",
                "toStatus": "approved"
            })),
            "manage"
        );
        assert_eq!(
            command_capability(&json!({
                "type": "upsert-operations-record",
                "record": {
                    "kind": "saved-view",
                    "value": { "id": "sv-1", "shared": true, "filters": { "board-kind": "workflow-board" } }
                }
            })),
            "manage"
        );
        assert_eq!(
            command_capability(&json!({
                "type": "upsert-commercial-record",
                "record": { "kind": "invoice", "value": { "id": "inv-1", "status": "issued" } }
            })),
            "comment"
        );
        assert_eq!(
            command_capability(&json!({
                "type": "upsert-commercial-record",
                "record": { "kind": "invoice", "value": { "id": "inv-1", "status": "paid" } }
            })),
            "manage"
        );
        assert_eq!(
            event_target(&json!({ "type": "upsert-task", "task": { "id": "t-9" } })),
            ("task".to_string(), "t-9".to_string())
        );
        assert_eq!(
            event_target(&json!({ "type": "evaluate-risks" })),
            ("risk-evaluation".to_string(), "project-risks".to_string())
        );
    }

    #[test]
    fn saved_view_guard_and_request_digest_hold() {
        let current = json!({
            "savedViews": [{
                "id": "sv-team",
                "shared": true,
                "filters": { "board-kind": "workflow-board" }
            }]
        });
        let cmd = json!({
            "type": "upsert-operations-record",
            "record": { "kind": "saved-view", "value": { "id": "sv-team", "shared": false } }
        });
        assert!(matches!(
            check_saved_view_manage_guard(&current, &cmd, &editor_access()),
            Err(PgRwError::Forbidden(_))
        ));
        assert!(check_saved_view_manage_guard(&current, &cmd, &manager_access()).is_ok());

        let d1 = build_command_request_digest(
            1,
            "550e8400-e29b-41d4-a716-446655440000",
            &json!({ "type": "evaluate-risks" }),
        );
        assert!(is_valid_fnv1a64_digest(&d1));
        let d2 = build_command_request_digest(
            2,
            "550e8400-e29b-41d4-a716-446655440000",
            &json!({ "type": "evaluate-risks" }),
        );
        assert_ne!(d1, d2);
    }
}
