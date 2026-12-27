#![forbid(unsafe_code)]
//! 공정(Workflow)·산출물·제출본·재제출·작업물 제출·검수 정책/결정 도메인 커맨드 구현.

use std::collections::{HashMap, HashSet};
use serde_json::{json, Value};

use super::ledger::{is_valid_identity, stable_production_fingerprint, WorkAccess};
use super::project_aggregate::{
    active_assignments, assert_project_identity, bad_req_extra, bool_f, canonical_process_key,
    conflict_msg, detect_task_dependency_cycles, episode_scope, f64_f, fail_issues, find_by_id,
    get_arr, i64_f, opt_str, production_revision_key, project_scope, same_production_revision,
    scope_contains, scope_depth, scope_intersects, set_arr, str_f, str_vec,
    task_has_approved_outputs, task_has_dep_inputs, task_has_review_outputs, transition_task,
    upsert_by_id, CommandResult, CLOSED_TASK_STATUSES, PRODUCTION_ROLE_TYPES, REVIEW_LANES,
};
use crate::crypto::parse_iso8601_ms;
use crate::http_types::{percent_decode_str, percent_encode_component};
use crate::routes::CoreState;
use crate::security_middleware::ApiError;

pub fn handle_workflow_review_command(
    state: &CoreState, agg: &Value, cmd: &Value, actor_user_id: &str, at: &str,
) -> Result<Option<CommandResult>, ApiError> {
    if str_f(cmd, "type") == "submit-task-output" {
        return Ok(Some(apply_submit_task_output(state, agg, cmd, actor_user_id, at)?));
    }
    handle_workflow_review_command_pure(agg, cmd, actor_user_id, at, 1)
}

pub(super) fn handle_workflow_review_command_pure(
    agg: &Value, cmd: &Value, actor_user_id: &str, at: &str, rev_num: i64,
) -> Result<Option<CommandResult>, ApiError> {
    match str_f(cmd, "type") {
        "configure-workflow" => Ok(Some(CommandResult::agg(apply_configure_workflow(agg, cmd, at)?))),
        "instantiate-workflow" => Ok(Some(CommandResult::agg(apply_instantiate_workflow(agg, cmd, at)?))),
        "transition-task-batch" => Ok(Some(CommandResult::agg(apply_transition_task_batch(agg, cmd, at)?))),
        "upsert-deliverable" => Ok(Some(CommandResult::agg(apply_upsert_deliverable(agg, cmd)?))),
        "upsert-submission" => Ok(Some(CommandResult::agg(apply_upsert_submission(agg, cmd, actor_user_id, at)?))),
        "upsert-studio-revision-link" => Ok(Some(apply_upsert_studio_link(agg, cmd, actor_user_id, at)?)),
        "submit-task-output" => Ok(Some(apply_submit_task_output_with_rev(agg, cmd, actor_user_id, at, rev_num)?)),
        "upsert-review-policy" => Ok(Some(CommandResult::agg(apply_upsert_review_policy(agg, cmd, at)?))),
        "record-review-decision" => Ok(Some(apply_record_review_decision(agg, cmd, actor_user_id, at)?)),
        _ => Ok(None),
    }
}

/// 일반 저장·워크플로 공정 안전 게이트 통합 검증.
pub fn assert_task_and_workflow_safety(before: &Value, after: &Value, at: &str) -> Result<(), ApiError> {
    let at_ms = parse_iso8601_ms(at).unwrap_or(0);
    let (b_tasks, a_tasks, a_asgns) = (get_arr(before, "tasks"), get_arr(after, "tasks"), get_arr(after, "assignments"));
    let completed: HashSet<String> = b_tasks.iter().filter(|t| matches!(str_f(t, "status"), "approved" | "done") && task_has_approved_outputs(t, before)).map(|t| str_f(t, "id").into()).collect();
    let b_map: HashMap<&str, &Value> = b_tasks.iter().map(|t| (str_f(t, "id"), t)).collect();
    let act_map: HashMap<&str, &Value> = active_assignments(&a_asgns, at_ms).into_iter().filter(|a| str_f(a, "status") == "active").map(|a| (str_f(a, "id"), a)).collect();
    let a_ids: HashSet<&str> = a_tasks.iter().map(|t| str_f(t, "id")).collect();
    let prof = after.get("workflowProfile").filter(|v| v.is_object());
    let steps = prof.and_then(|p| p.get("steps")).and_then(Value::as_array).cloned().unwrap_or_default();
    let step_map: HashMap<&str, &Value> = steps.iter().map(|s| (canonical_process_key(str_f(s, "key")), s)).collect();
    let (mut issues, mut wf_issues) = (Vec::new(), Vec::new());

    for t in &a_tasks {
        let (tid, title, st, pkey) = (str_f(t, "id"), str_f(t, "title"), str_f(t, "status"), str_f(t, "processKey"));
        let cur = b_map.get(tid).copied();
        let (t_pid, t_sc) = (str_f(t, "projectId"), t.get("scope").unwrap_or(&Value::Null));
        let avail = |id: &str| act_map.get(id).is_some_and(|a| str_f(a, "projectId") == t_pid && a.get("scope").is_some_and(|s| scope_contains(s, t_sc)));
        let sc_chg = cur.is_some_and(|c| c.get("scope") != t.get("scope"));
        let old_a: Option<HashSet<String>> = cur.filter(|_| !sc_chg).map(|c| str_vec(c, "assignmentIds").into_iter().collect());
        let old_r: Option<HashSet<String>> = cur.filter(|_| !sc_chg).map(|c| str_vec(c, "reviewerAssignmentIds").into_iter().collect());
        let added = str_vec(t, "assignmentIds").into_iter().filter(|id| !old_a.as_ref().is_some_and(|s| s.contains(id)))
            .chain(str_vec(t, "reviewerAssignmentIds").into_iter().filter(|id| !old_r.as_ref().is_some_and(|s| s.contains(id))));
        if added.into_iter().any(|id| !avail(&id)) { issues.push(format!("{title}: 현재 활동 기간과 작업 범위에 맞는 담당자·검수자만 새로 배정할 수 있어요.")); }
        if cur.map(|c| str_f(c, "status")) != Some(st) && st == "in-progress" && !str_vec(t, "assignmentIds").iter().any(|id| avail(id)) {
            issues.push(format!("{title}: 작업을 시작하기 전에 활성 담당자를 배정하세요."));
        }
        let same_st = cur.map(|c| str_f(c, "status")) == Some(st);
        let skip_core = same_st && (!matches!(st, "approved" | "done" | "conditionally-approved")
            || cur.is_some_and(|c| c.get("inputRevisionRefs") == t.get("inputRevisionRefs") && c.get("outputDeliverableIds") == t.get("outputDeliverableIds")));
        if !skip_core {
            if cur.is_none() && !matches!(st, "draft" | "ready" | "needs-input") { issues.push(format!("{title}: 새 작업은 초안 또는 입력 준비 상태에서 시작하세요.")); }
            else {
                if let Some(c) = cur.filter(|c| str_f(c, "status") != st) {
                    let mut p = t.clone();
                    if let Some(o) = p.as_object_mut() { o.insert("status".into(), json!(str_f(c, "status"))); }
                    if transition_task(&p, st, &completed).is_err() { issues.push(format!("{title}: 공정 순서·선행 작업·고정 입력을 확인하세요.")); }
                }
                if matches!(st, "approved" | "done" | "conditionally-approved") {
                    if !task_has_approved_outputs(t, after) { issues.push(format!("{title}: 최신 승인 제출본이 있어야 승인·완료할 수 있어요.")); }
                    if !task_has_dep_inputs(t, after) { issues.push(format!("{title}: 선행 공정의 현재 승인 버전을 입력에 고정하세요.")); }
                }
                if matches!(st, "internal-review" | "external-review") {
                    if !task_has_review_outputs(t, after) { issues.push(format!("{title}: 검수 요청 전에 현재 제출본을 저장하세요.")); }
                    if !str_vec(t, "reviewerAssignmentIds").iter().any(|id| avail(id)) { issues.push(format!("{title}: 활성 검수자를 배정하세요.")); }
                }
                if st == "in-progress" && !task_has_dep_inputs(t, before) { issues.push(format!("{title}: 선행 공정의 현재 승인 버전을 입력에 고정하세요.")); }
            }
        }
        if prof.is_some() {
            let step = step_map.get(canonical_process_key(pkey)).copied();
            if cur.is_none() && st != "draft" { wf_issues.push(format!("{title}: 새 작업은 초안에서 시작해야 해요.")); }
            if (cur.is_none() || cur.is_some_and(|c| str_f(c, "processKey") != pkey)) && step.is_none() { wf_issues.push(format!("{title}: 설정에 없는 공정이에요.")); }
            let deps = str_vec(t, "dependencyTaskIds");
            let dset: HashSet<&str> = deps.iter().map(String::as_str).collect();
            if deps.iter().any(|d| d == tid || !a_ids.contains(d.as_str())) || dset.len() != deps.len() { wf_issues.push(format!("{title}: 선행 작업이 없거나 중복됐어요.")); }
        }
    }
    fail_issues("작업 인계 조건을 충족하지 못했어요.", issues)?;
    if prof.is_some() {
        let wip = |list: &[Value], k: &str| list.iter().filter(|t| canonical_process_key(str_f(t, "processKey")) == canonical_process_key(k) && str_f(t, "status") == "in-progress").count() as i64;
        for s in &steps {
            let sk = str_f(s, "key");
            if let Some(lim) = i64_f(s, "wipLimit") {
                let cnt = wip(&a_tasks, sk);
                if cnt > lim && cnt > wip(&b_tasks, sk) { wf_issues.push(format!("{}: 동시 작업 제한 {lim}개를 초과해요.", str_f(s, "name"))); }
            }
        }
        if !detect_task_dependency_cycles(&a_tasks).is_empty() { wf_issues.push("작업 의존성에 순환이 있어요.".into()); }
        fail_issues("공정 운영 조건을 충족하지 못했어요.", wf_issues)?;
    }
    Ok(())
}

// --- Workflow 커맨드 ---
fn apply_configure_workflow(agg: &Value, cmd: &Value, at: &str) -> Result<Value, ApiError> {
    let cur_rev = agg.pointer("/workflowProfile/revision").and_then(Value::as_i64).unwrap_or(0);
    if Some(cur_rev) != i64_f(cmd, "expectedWorkflowRevision") { return Err(conflict_msg("공정 설정이 변경됐어요. 최신 설정을 확인한 뒤 다시 저장하세요.")); }
    let prof = cmd.get("profile").filter(|v| v.is_object()).ok_or_else(|| ApiError::bad_request("workflow profile이 필요해요."))?;
    let mut iss = Vec::new();
    if str_f(prof, "projectId") != str_f(agg, "projectId") { iss.push("프로젝트가 일치하지 않아요.".into()); }
    let name = str_f(prof, "name").trim();
    if name.is_empty() || name.chars().count() > 120 { iss.push("공정 이름은 1~120자로 입력하세요.".into()); }
    if i64_f(prof, "revision").unwrap_or(0) != cur_rev + 1 { iss.push("공정 설정이 변경됐어요. 최신 설정을 다시 불러오세요.".into()); }
    if agg.pointer("/workflowProfile/id").and_then(Value::as_str).is_some_and(|oid| str_f(prof, "id") != oid) { iss.push("공정 설정 식별자는 바꿀 수 없어요.".into()); }
    let steps = prof.get("steps").and_then(Value::as_array).cloned().unwrap_or_default();
    if steps.is_empty() || steps.len() > 32 { iss.push("공정은 1~32개로 구성하세요.".into()); }
    let keys: HashSet<&str> = steps.iter().map(|s| str_f(s, "key")).collect();
    let ckeys: HashSet<&str> = steps.iter().map(|s| canonical_process_key(str_f(s, "key"))).collect();
    if keys.len() != steps.len() { iss.push("공정 키는 중복될 수 없어요.".into()); }
    if ckeys.len() != steps.len() { iss.push("같은 의미의 레거시 공정과 새 공정은 함께 등록할 수 없어요.".into()); }
    for s in &steps {
        let (sk, sn) = (str_f(s, "key"), str_f(s, "name"));
        if sk.is_empty() || sk.len() > 80 || !sk.as_bytes()[0].is_ascii_lowercase() || !sk.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-') { iss.push(format!("{sn}: 공정 키 형식이 올바르지 않아요.")); }
        if sn.trim().is_empty() || sn.chars().count() > 120 { iss.push("단계 이름은 1~120자로 입력하세요.".into()); }
        if !PRODUCTION_ROLE_TYPES.contains(&str_f(s, "defaultRole")) { iss.push(format!("{sn}: 담당 역할을 확인하세요.")); }
        if i64_f(s, "wipLimit").is_some_and(|w| !(1..=1000).contains(&w)) { iss.push(format!("{sn}: 동시 작업 수는 1~1000 또는 제한 없음이에요.")); }
        if !f64_f(s, "estimateHours").is_some_and(|e| (0.0..=10000.0).contains(&e)) { iss.push(format!("{sn}: 예상 공수를 확인하세요.")); }
        let deps = str_vec(s, "dependsOn");
        if deps.iter().collect::<HashSet<_>>().len() != deps.len() || deps.iter().any(|d| d == sk || !keys.contains(d.as_str())) { iss.push(format!("{sn}: 선행 공정을 확인하세요.")); }
    }
    let dg: HashMap<&str, Vec<String>> = steps.iter().map(|s| (str_f(s, "key"), str_vec(s, "dependsOn"))).collect();
    let (mut vis, mut vg) = (HashSet::new(), HashSet::new());
    fn cyc<'a>(k: &'a str, g: &HashMap<&'a str, Vec<String>>, vg: &mut HashSet<String>, vis: &mut HashSet<String>) -> bool {
        if vg.contains(k) { return true; }
        if vis.contains(k) { return false; }
        vg.insert(k.into());
        let hit = g.get(k).is_some_and(|ds| ds.iter().any(|d| g.get_key_value(d.as_str()).is_some_and(|(&dk, _)| cyc(dk, g, vg, vis))));
        vg.remove(k); vis.insert(k.into()); hit
    }
    if steps.iter().any(|s| cyc(str_f(s, "key"), &dg, &mut vg, &mut vis)) { iss.push("선행 공정이 순환해요. 연결을 한 개 이상 해제하세요.".into()); }
    let tasks = get_arr(agg, "tasks");
    if let Some(psteps) = agg.pointer("/workflowProfile/steps").and_then(Value::as_array) {
        for ps in psteps {
            let pck = canonical_process_key(str_f(ps, "key"));
            if !ckeys.contains(pck) && tasks.iter().any(|t| canonical_process_key(str_f(t, "processKey")) == pck && !CLOSED_TASK_STATUSES.contains(&str_f(t, "status"))) {
                iss.push(format!("{}: 진행할 작업이 남아 있어 삭제할 수 없어요.", str_f(ps, "name")));
            }
        }
    }
    fail_issues("공정 설정을 저장할 수 없어요.", iss)?;
    let mut stored = prof.clone();
    if let Some(o) = stored.as_object_mut() { o.insert("updatedAt".into(), json!(at)); }
    let mut next = agg.clone();
    if let Some(o) = next.as_object_mut() { o.insert("workflowProfile".into(), stored); }
    Ok(next)
}

fn apply_instantiate_workflow(agg: &Value, cmd: &Value, at: &str) -> Result<Value, ApiError> {
    let prof = agg.get("workflowProfile").filter(|v| v.is_object()).ok_or_else(|| ApiError::bad_request("공정 설정을 먼저 저장하세요."))?;
    if i64_f(prof, "revision") != i64_f(cmd, "workflowRevision") { return Err(conflict_msg("작업 생성 전에 최신 공정 설정을 확인하세요.")); }
    let (ep_id, inst_id) = (str_f(cmd, "episodeId"), str_f(cmd, "instanceId"));
    if !get_arr(agg, "episodes").iter().any(|e| str_f(e, "episodeId") == ep_id) { return Err(ApiError::bad_request("작업을 생성할 회차를 찾을 수 없어요.")); }
    if inst_id.len() != 36 || inst_id.as_bytes().get(14) != Some(&b'4') { return Err(ApiError::bad_request("작업 생성 식별자가 올바르지 않아요.")); }
    let (pid, all_tasks, asgns, at_ms) = (str_f(agg, "projectId"), get_arr(agg, "tasks"), get_arr(agg, "assignments"), parse_iso8601_ms(at).unwrap_or(0));
    let existing: Vec<&Value> = all_tasks.iter().filter(|t| t.pointer("/scope/kind").and_then(Value::as_str) == Some("episode") && t.pointer("/scope/id").and_then(Value::as_str) == Some(ep_id) && !matches!(str_f(t, "status"), "cancelled" | "out-of-scope")).collect();
    let steps = prof.get("steps").and_then(Value::as_array).cloned().unwrap_or_default();
    let mut id_map: HashMap<String, Vec<String>> = HashMap::new();
    for (idx, s) in steps.iter().enumerate() {
        let sk = str_f(s, "key");
        let ms: Vec<String> = existing.iter().filter(|t| canonical_process_key(str_f(t, "processKey")) == canonical_process_key(sk)).map(|t| str_f(t, "id").into()).collect();
        let gid = format!("task:{inst_id}:{idx}");
        if ms.is_empty() && all_tasks.iter().any(|t| str_f(t, "id") == gid) { return Err(ApiError::bad_request("작업 생성 식별자가 다른 회차에 사용됐어요.")); }
        id_map.insert(sk.into(), if ms.is_empty() { vec![gid] } else { ms });
    }
    let mut next_tasks = all_tasks.clone();
    for s in &steps {
        let sk = str_f(s, "key");
        if existing.iter().any(|t| canonical_process_key(str_f(t, "processKey")) == canonical_process_key(sk)) { continue; }
        let tid = id_map.get(sk).and_then(|v| v.first()).cloned().ok_or_else(|| ApiError::bad_request("공정 식별자를 찾을 수 없어요."))?;
        let cands: Vec<String> = asgns.iter().filter(|a| {
            str_f(a, "roleType") == str_f(s, "defaultRole") && str_f(a, "status") == "active"
                && parse_iso8601_ms(str_f(a, "startsAt")).is_some_and(|st| st <= at_ms)
                && opt_str(a, "endsAt").is_none_or(|e| parse_iso8601_ms(e).is_some_and(|em| em > at_ms))
                && ((a.pointer("/scope/kind").and_then(Value::as_str) == Some("project") && a.pointer("/scope/id").and_then(Value::as_str) == Some(pid))
                    || (a.pointer("/scope/kind").and_then(Value::as_str) == Some("episode") && a.pointer("/scope/id").and_then(Value::as_str) == Some(ep_id)))
        }).map(|a| str_f(a, "id").into()).collect();
        let deps: Vec<String> = str_vec(s, "dependsOn").iter().flat_map(|k| id_map.get(k).cloned().unwrap_or_default()).collect();
        let (est, desc) = (f64_f(s, "estimateHours").unwrap_or(0.0), str_f(s, "description"));
        next_tasks.push(json!({
            "id": tid, "projectId": pid, "scope": episode_scope(pid, ep_id), "processKey": sk, "title": str_f(s, "name"),
            "status": "draft", "priority": "normal", "assignmentIds": if cands.len() == 1 { cands } else { vec![] },
            "reviewerAssignmentIds": [], "inputRevisionRefs": [], "outputDeliverableIds": [], "dependencyTaskIds": deps,
            "dueAt": null, "statusChangedAt": at, "startedAt": null, "completedAt": null,
            "estimateHours": { "optimistic": est * 0.75, "likely": est, "pessimistic": est * 1.5 },
            "completionCriteria": s.get("completionCriteria").cloned().unwrap_or_else(|| json!([])), "sourceAgreementMilestoneId": null,
            "briefBlocks": if desc.is_empty() { json!([]) } else { json!([{ "id": "brief", "kind": "paragraph", "text": desc }]) },
        }));
    }
    let mut next = agg.clone();
    set_arr(&mut next, "tasks", next_tasks);
    Ok(next)
}

fn apply_transition_task_batch(agg: &Value, cmd: &Value, at: &str) -> Result<Value, ApiError> {
    let trs = cmd.get("transitions").and_then(Value::as_array).cloned().unwrap_or_default();
    if trs.is_empty() || trs.len() > 200 || trs.iter().map(|t| str_f(t, "taskId")).collect::<HashSet<_>>().len() != trs.len() {
        return Err(ApiError::bad_request("작업은 중복 없이 1~200개까지 선택하세요."));
    }
    let (tasks, asgns, at_ms) = (get_arr(agg, "tasks"), get_arr(agg, "assignments"), parse_iso8601_ms(at).unwrap_or(0));
    let completed: HashSet<String> = tasks.iter().filter(|t| matches!(str_f(t, "status"), "approved" | "done") && task_has_approved_outputs(t, agg)).map(|t| str_f(t, "id").into()).collect();
    let act_map: HashMap<&str, &Value> = active_assignments(&asgns, at_ms).into_iter().filter(|a| str_f(a, "status") == "active").map(|a| (str_f(a, "id"), a)).collect();
    let mut changed = HashMap::new();
    for e in &trs {
        let (tid, from_st, to_st) = (str_f(e, "taskId"), str_f(e, "fromStatus"), str_f(e, "toStatus"));
        let task = find_by_id(&tasks, tid).filter(|t| str_f(t, "status") == from_st)
            .ok_or_else(|| conflict_msg("작업 상태가 변경됐어요. 최신 상태에서 다시 이동하세요."))?;
        let (title, t_pid, t_sc) = (str_f(task, "title"), str_f(task, "projectId"), task.get("scope").unwrap_or(&Value::Null));
        let avail = |id: &str| act_map.get(id).is_some_and(|a| str_f(a, "projectId") == t_pid && a.get("scope").is_some_and(|s| scope_contains(s, t_sc)));
        if matches!(to_st, "approved" | "conditionally-approved") { return Err(ApiError::bad_request("승인은 작업 보드가 아니라 고정 검수 절차에서 처리하세요.")); }
        if to_st == "in-progress" && !str_vec(task, "assignmentIds").iter().any(|id| avail(id)) { return Err(ApiError::bad_request(&format!("{title}: 활성 담당자를 배정하세요."))); }
        if matches!(to_st, "internal-review" | "external-review") && !str_vec(task, "reviewerAssignmentIds").iter().any(|id| avail(id)) { return Err(ApiError::bad_request(&format!("{title}: 활성 검수자 배정이 필요해요."))); }
        if to_st == "in-progress" && !task_has_dep_inputs(task, agg) { return Err(ApiError::bad_request(&format!("{title}: 선행 작업의 현재 승인 버전을 입력에 고정하세요."))); }
        if matches!(to_st, "internal-review" | "external-review") && !task_has_review_outputs(task, agg) { return Err(ApiError::bad_request(&format!("{title}: 검수 요청 전에 현재 제출본을 저장하세요."))); }
        if to_st == "done" && !task_has_approved_outputs(task, agg) { return Err(ApiError::bad_request("승인된 제출본이 연결된 작업만 완료할 수 있어요.")); }
        let mut nt = transition_task(task, to_st, &completed).map_err(|m| ApiError::bad_request(&m))?;
        if let Some(o) = nt.as_object_mut() {
            o.insert("statusChangedAt".into(), json!(at));
            if o.get("startedAt").is_none_or(Value::is_null) && to_st == "in-progress" { o.insert("startedAt".into(), json!(at)); }
            o.insert("completedAt".into(), if to_st == "done" { json!(at) } else { Value::Null });
        }
        changed.insert(tid.to_string(), nt);
    }
    let next_tasks: Vec<Value> = tasks.into_iter().map(|t| changed.remove(str_f(&t, "id")).unwrap_or(t)).collect();
    let mut next = agg.clone();
    set_arr(&mut next, "tasks", next_tasks);
    assert_task_and_workflow_safety(agg, &next, at)?;
    Ok(next)
}

// --- 검수 정책 · 결정 ---
fn eligible_review_asgns<'a>(agg: &'a Value, scope: &Value, at_ms: i64, asgns: &'a [Value], parties: &'a [Value]) -> Vec<&'a Value> {
    let pid = str_f(agg, "projectId");
    if !scope_contains(&project_scope(pid), scope) { return Vec::new(); }
    let pmap: HashMap<&str, &Value> = parties.iter().map(|p| (str_f(p, "id"), p)).collect();
    active_assignments(asgns, at_ms).into_iter().filter(|a| {
        str_f(a, "status") == "active" && str_f(a, "projectId") == pid
            && pmap.get(str_f(a, "partyId")).is_some_and(|p| str_f(p, "status") == "active" && opt_str(p, "accountUserId").is_some_and(is_valid_identity))
            && a.get("scope").is_some_and(|s| scope_contains(&project_scope(pid), s) && scope_contains(s, scope))
    }).collect()
}

pub fn evaluate_review_approval(policy: &Value, decisions: &[Value]) -> Value {
    let lanes = policy.get("lanes").and_then(Value::as_array).cloned().unwrap_or_default();
    let mut lcnt: HashMap<&str, usize> = HashMap::new();
    for l in &lanes { *lcnt.entry(str_f(l, "lane")).or_default() += 1; }
    let mut latest: HashMap<String, (&Value, i64)> = HashMap::new();
    for d in decisions {
        let (k, ts) = (format!("{}:{}", str_f(d, "lane"), str_f(d, "assignmentId")), parse_iso8601_ms(str_f(d, "createdAt")).unwrap_or(0));
        if latest.get(&k).is_none_or(|(_, p)| ts >= *p) { latest.insert(k, (d, ts)); }
    }
    let qb_acc = opt_str(policy, "quorumBasis") == Some("accounts");
    let (mut results, mut blocking, mut all_ok) = (Vec::new(), Vec::new(), true);
    for lp in &lanes {
        let (ln, q) = (str_f(lp, "lane"), i64_f(lp, "quorum").unwrap_or(1) as usize);
        let (elig, vetos): (HashSet<String>, HashSet<String>) = (str_vec(lp, "eligibleAssignmentIds").into_iter().collect(), str_vec(lp, "vetoAssignmentIds").into_iter().collect());
        let ldecs: Vec<&Value> = latest.values().map(|(d, _)| *d).filter(|d| str_f(d, "lane") == ln && elig.contains(str_f(d, "assignmentId"))).collect();
        let app_d: Vec<&Value> = ldecs.iter().copied().filter(|d| matches!(str_f(d, "value"), "approve" | "approve-with-conditions") && (!qb_acc || opt_str(d, "reviewerAccountUserId").is_some_and(is_valid_identity))).collect();
        let apps = if qb_acc { app_d.iter().filter_map(|d| opt_str(d, "reviewerAccountUserId")).collect::<HashSet<_>>().len() } else { app_d.len() };
        let aids: HashSet<&str> = app_d.iter().map(|d| str_f(d, "assignmentId")).collect();
        let miss: Vec<String> = str_vec(lp, "requiredAssignmentIds").into_iter().filter(|id| !aids.contains(id.as_str())).collect();
        let vetoed: Vec<String> = ldecs.iter().filter(|d| str_f(d, "value") == "veto" && vetos.contains(str_f(d, "assignmentId"))).map(|d| str_f(d, "assignmentId").into()).collect();
        let creq: Vec<String> = ldecs.iter().filter(|d| str_f(d, "value") == "request-changes").map(|d| str_f(d, "assignmentId").into()).collect();
        let ok = lcnt.get(ln) == Some(&1) && apps >= q && miss.is_empty() && vetoed.is_empty() && creq.is_empty();
        if !ok { all_ok = false; if bool_f(lp, "blocksPublication") { blocking.push(ln.to_string()); } }
        results.push(json!({ "lane": ln, "approved": ok, "approvals": apps, "requiredApprovals": q, "missingRequiredAssignmentIds": miss, "vetoedByAssignmentIds": vetoed, "changeRequestedByAssignmentIds": creq }));
    }
    json!({ "approved": all_ok, "blockingLanes": blocking, "laneResults": results })
}

fn validate_review_dec(policy: &Value, dec: &Value) -> Vec<String> {
    let lanes: Vec<&Value> = policy.get("lanes").and_then(Value::as_array).map(|a| a.iter().filter(|l| str_f(l, "lane") == str_f(dec, "lane")).collect()).unwrap_or_default();
    if lanes.len() > 1 { return vec!["duplicate-review-lane".into()]; }
    let Some(lp) = lanes.first() else { return vec!["unknown-review-lane".into()] };
    let (mut iss, aid) = (Vec::new(), str_f(dec, "assignmentId"));
    if !str_vec(lp, "eligibleAssignmentIds").iter().any(|id| id == aid) { iss.push("reviewer-not-eligible".into()); }
    match str_f(dec, "value") {
        "veto" => {
            if !str_vec(lp, "vetoAssignmentIds").iter().any(|id| id == aid) { iss.push("reviewer-cannot-veto".into()); }
            if opt_str(dec, "reasonCode").is_none_or(|s| s.trim().is_empty()) { iss.push("veto-reason-required".into()); }
            if dec.get("evidenceScopeRefs").and_then(Value::as_array).is_none_or(Vec::is_empty) { iss.push("veto-evidence-required".into()); }
        }
        "request-changes" if opt_str(dec, "reasonCode").is_none_or(|s| s.trim().is_empty()) => iss.push("change-reason-required".into()),
        "approve-with-conditions" if str_vec(dec, "conditions").is_empty() => iss.push("approval-conditions-required".into()),
        _ => {}
    }
    iss
}

fn apply_upsert_review_policy(agg: &Value, cmd: &Value, at: &str) -> Result<Value, ApiError> {
    let pol = cmd.get("policy").filter(|v| v.is_object()).ok_or_else(|| ApiError::bad_request("policy가 필요해요."))?;
    let (pid, at_ms, asgns, parties) = (str_f(agg, "projectId"), parse_iso8601_ms(at).unwrap_or(0), get_arr(agg, "assignments"), get_arr(agg, "parties"));
    let psc = pol.get("scope").unwrap_or(&Value::Null);
    let mut iss = Vec::new();
    if !is_valid_identity(str_f(pol, "id")) || str_f(pol, "projectId") != pid || !scope_contains(&project_scope(pid), psc) { iss.push("검수 정책의 프로젝트와 범위를 확인하세요.".into()); }
    if !i64_f(pol, "responseDueHours").is_some_and(|h| (1..=8_760).contains(&h)) { iss.push("검수 응답 기한을 확인하세요.".into()); }
    let lanes = pol.get("lanes").and_then(Value::as_array).cloned().unwrap_or_default();
    if lanes.is_empty() || lanes.len() > 20 || lanes.iter().map(|l| str_f(l, "lane")).collect::<HashSet<_>>().len() != lanes.len() { iss.push("검수 영역은 중복 없이 1~20개로 구성하세요.".into()); }
    let avail: HashMap<&str, &Value> = eligible_review_asgns(agg, psc, at_ms, &asgns, &parties).into_iter().map(|a| (str_f(a, "id"), a)).collect();
    let pmap: HashMap<&str, &Value> = parties.iter().map(|p| (str_f(p, "id"), p)).collect();
    for l in &lanes {
        let ln = str_f(l, "lane");
        if !REVIEW_LANES.contains(&ln) { iss.push("지원하지 않는 검수 영역이에요.".into()); }
        let (elig, reqs, vetos) = (str_vec(l, "eligibleAssignmentIds"), str_vec(l, "requiredAssignmentIds"), str_vec(l, "vetoAssignmentIds"));
        let eset: HashSet<&str> = elig.iter().map(String::as_str).collect();
        if elig.is_empty() || elig.iter().any(|id| !avail.contains_key(id.as_str())) { iss.push(format!("{ln}: 활성 검수 역할을 선택하세요.")); }
        if reqs.iter().chain(vetos.iter()).any(|id| !eset.contains(id.as_str())) { iss.push(format!("{ln}: 필수·거부권 역할은 검수 가능 역할 안에서 선택하세요.")); }
        let cap = if opt_str(pol, "quorumBasis") == Some("accounts") { elig.iter().filter_map(|id| avail.get(id.as_str()).and_then(|a| pmap.get(str_f(a, "partyId")).and_then(|p| opt_str(p, "accountUserId")))).collect::<HashSet<_>>().len() } else { eset.len() };
        if !i64_f(l, "quorum").is_some_and(|q| q >= 1 && (q as usize) <= cap) { iss.push(format!("{ln}: 정족수를 확인하세요.")); }
    }
    let pols = get_arr(agg, "reviewPolicies");
    if iss.is_empty() && pols.iter().any(|e| str_f(e, "id") != str_f(pol, "id") && e.get("scope").is_some_and(|s| scope_contains(s, psc) && scope_contains(psc, s))) {
        iss.push("같은 범위에는 검수 정책이 이미 있어요.".into());
    }
    fail_issues("검수 정책을 저장할 수 없어요.", iss)?;
    let mut next = agg.clone();
    set_arr(&mut next, "reviewPolicies", upsert_by_id(&pols, pol.clone()));
    Ok(next)
}

fn apply_record_review_decision(agg: &Value, cmd: &Value, actor_user_id: &str, at: &str) -> Result<CommandResult, ApiError> {
    let (pols, decs, subs, dels) = (get_arr(agg, "reviewPolicies"), get_arr(agg, "reviewDecisions"), get_arr(agg, "submissions"), get_arr(agg, "deliverables"));
    let pol = find_by_id(&pols, str_f(cmd, "policyId")).ok_or_else(|| ApiError::bad_request("검수 정책을 찾을 수 없어요."))?;
    let dec = cmd.get("decision").filter(|v| v.is_object()).ok_or_else(|| ApiError::bad_request("decision이 필요해요."))?;
    if find_by_id(&decs, str_f(dec, "id")).is_some() { return Err(conflict_msg("이미 기록된 검수 결정은 바꿀 수 없어요. 새 결정 ID로 기록하세요.")); }
    if opt_str(dec, "reviewerAccountUserId").is_some_and(|u| u != actor_user_id) { return Err(ApiError::forbidden("검수 계정 식별자는 현재 로그인 계정과 일치해야 해요.")); }
    let sub = find_by_id(&subs, str_f(dec, "reviewRoundId"));
    let del = sub.and_then(|s| find_by_id(&dels, str_f(s, "deliverableId")));
    if let Some(s) = sub {
        if del.is_none_or(|d| opt_str(d, "currentSubmissionId") != Some(str_f(s, "id"))) || str_f(s, "status") != "in-review" {
            return Err(ApiError::bad_request("현재 검수 중인 제출본에만 결정을 기록할 수 있어요."));
        }
    }
    let scope = del.and_then(|d| d.get("scope")).or_else(|| pol.get("scope")).unwrap_or(&Value::Null);
    if !scope_contains(pol.get("scope").unwrap_or(&Value::Null), scope) { return Err(ApiError::bad_request("검수 정책 범위와 제출본이 일치하지 않아요.")); }
    let (asgns, parties, at_ms) = (get_arr(agg, "assignments"), get_arr(agg, "parties"), parse_iso8601_ms(at).unwrap_or(0));
    let apids: HashSet<&str> = parties.iter().filter(|p| str_f(p, "status") == "active" && opt_str(p, "accountUserId") == Some(actor_user_id)).map(|p| str_f(p, "id")).collect();
    if !eligible_review_asgns(agg, scope, at_ms, &asgns, &parties).iter().any(|a| str_f(a, "id") == str_f(dec, "assignmentId") && apids.contains(str_f(a, "partyId"))) {
        return Err(ApiError::forbidden("현재 사용자의 활성 검수 역할과 대상 범위로만 결정을 기록할 수 있어요."));
    }
    let mut stored = dec.clone();
    if let Some(o) = stored.as_object_mut() { o.insert("reviewerAccountUserId".into(), json!(actor_user_id)); o.insert("createdAt".into(), json!(at)); }
    fail_issues("검수 결정을 기록할 수 없어요.", validate_review_dec(pol, &stored))?;
    let mut next_decs = decs;
    next_decs.push(stored);
    let rdecs: Vec<Value> = next_decs.iter().filter(|d| str_f(d, "reviewRoundId") == str_f(dec, "reviewRoundId")).cloned().collect();
    let app = evaluate_review_approval(pol, &rdecs);
    let mut next = agg.clone();
    set_arr(&mut next, "reviewDecisions", next_decs);
    Ok(CommandResult::with_derived(next, json!({ "approval": app })))
}

// --- 산출물·제출본·스튜디오 링크·작업물 제출·재제출 ---
fn apply_upsert_deliverable(agg: &Value, cmd: &Value) -> Result<Value, ApiError> {
    let del = cmd.get("deliverable").filter(|v| v.is_object()).ok_or_else(|| ApiError::bad_request("deliverable이 필요해요."))?;
    assert_project_identity(agg, del)?;
    let list = get_arr(agg, "deliverables");
    let cur = find_by_id(&list, str_f(del, "id"));
    let mut iss = Vec::new();
    if str_f(del, "type").trim().is_empty() { iss.push("deliverable-type-missing".into()); }
    if str_f(del, "expectedFormat").trim().is_empty() { iss.push("deliverable-format-missing".into()); }
    if str_vec(del, "completionCriteria").is_empty() { iss.push("deliverable-criteria-missing".into()); }
    if opt_str(del, "approvedSubmissionId").is_some() && opt_str(del, "currentSubmissionId") != opt_str(del, "approvedSubmissionId") { iss.push("deliverable-approved-not-current".into()); }
    if opt_str(del, "currentSubmissionId") != cur.and_then(|c| opt_str(c, "currentSubmissionId")) || opt_str(del, "approvedSubmissionId") != cur.and_then(|c| opt_str(c, "approvedSubmissionId")) { iss.push("deliverable-submission-pointers-managed-by-submission".into()); }
    if let Some(c) = cur.filter(|c| opt_str(c, "approvedSubmissionId").is_some()) {
        if c.get("scope") != del.get("scope") || str_f(c, "type") != str_f(del, "type") || str_f(c, "expectedFormat") != str_f(del, "expectedFormat") { iss.push("approved-deliverable-contract-mutated".into()); }
    }
    fail_issues("산출물 정의를 저장할 수 없어요.", iss)?;
    let mut next = agg.clone();
    set_arr(&mut next, "deliverables", upsert_by_id(&list, del.clone()));
    Ok(next)
}

fn is_resub_ref(s: &str) -> bool {
    if let Some(r) = s.strip_prefix("resubmit-prev:") { return is_valid_identity(r); }
    if let Some(n) = s.strip_prefix("resubmit-note:") { return !n.is_empty() && n.len() <= 36_000 && percent_decode_str(n).is_some_and(|d| d.chars().count() <= 4_000); }
    ["resubmit-changed-cuts:", "resubmit-resolved-reqs:", "resubmit-open-reqs:"].iter().any(|p| s.strip_prefix(p).is_some_and(|ids| ids.is_empty() || ids.split(',').all(is_valid_identity)))
}

fn assert_sub_actor(agg: &Value, sub: &Value, actor_user_id: &str, at: &str) -> Result<(), ApiError> {
    let (subs, dels, decs) = (get_arr(agg, "submissions"), get_arr(agg, "deliverables"), get_arr(agg, "reviewDecisions"));
    let (sid, st, cur, del) = (str_f(sub, "id"), str_f(sub, "status"), find_by_id(&subs, str_f(sub, "id")), find_by_id(&dels, str_f(sub, "deliverableId")));
    if cur.is_none() && decs.iter().any(|d| str_f(d, "reviewRoundId") == sid) { return Err(ApiError::bad_request("새 제출본 ID는 이미 사용한 검수 회차 ID와 겹칠 수 없어요.")); }
    if cur.is_none() && st != "submitted" { return Err(ApiError::bad_request("새 제출본은 제출 상태에서 검수를 시작해야 해요.")); }
    let (asgns, parties, at_ms) = (get_arr(agg, "assignments"), get_arr(agg, "parties"), parse_iso8601_ms(at).unwrap_or(0));
    let apids: HashSet<&str> = parties.iter().filter(|p| str_f(p, "status") == "active" && opt_str(p, "accountUserId") == Some(actor_user_id)).map(|p| str_f(p, "id")).collect();
    if st == "approved" && cur.map(|c| str_f(c, "status")) != Some("approved") {
        let d = del.ok_or_else(|| ApiError::bad_request("제출본의 산출물을 찾을 수 없어요."))?;
        if cur.map(|c| str_f(c, "status")) != Some("in-review") || opt_str(d, "currentSubmissionId") != Some(sid) { return Err(ApiError::bad_request("현재 검수 중인 제출본만 승인할 수 있어요.")); }
        let dsc = d.get("scope").unwrap_or(&Value::Null);
        let stale: Vec<String> = get_arr(agg, "tasks").into_iter().filter(|t| {
            str_vec(t, "outputDeliverableIds").iter().any(|id| id == str_f(d, "id")) && scope_contains(t.get("scope").unwrap_or(&Value::Null), dsc) && {
                let mut pr = t.clone(); if let Some(o) = pr.as_object_mut() { o.insert("inputRevisionRefs".into(), sub["inputRevisionRefs"].clone()); }
                !task_has_dep_inputs(&pr, agg)
            }
        }).map(|t| format!("{}: 선행 공정의 현재 승인 버전을 입력에 고정하세요.", str_f(&t, "title"))).collect();
        fail_issues("현재 선행 입력과 일치하는 제출본만 새로 승인할 수 있어요.", stale)?;
        let ahids: HashSet<String> = get_arr(agg, "handoffs").into_iter().filter(|h| !matches!(str_f(h, "status"), "cancelled" | "superseded") && scope_intersects(&episode_scope(str_f(agg, "projectId"), str_f(h, "episodeId")), dsc)).map(|h| str_f(&h, "id").into()).collect();
        let blks: Vec<String> = get_arr(agg, "clarifications").into_iter().filter(|c| bool_f(c, "blocking") && matches!(str_f(c, "status"), "open" | "answered") && ahids.contains(str_f(c, "handoffId")) && scope_intersects(c.get("scope").unwrap_or(&Value::Null), dsc)).map(|c| str_f(&c, "id").into()).collect();
        if !blks.is_empty() { return Err(bad_req_extra("현재 인수인계의 차단 질문을 해결한 뒤 승인하세요.", "clarificationIds", json!(blks))); }
        let pols = get_arr(agg, "reviewPolicies");
        let pol = pols.iter().filter(|p| scope_contains(p.get("scope").unwrap_or(&Value::Null), dsc)).max_by_key(|p| scope_depth(p.get("scope").unwrap_or(&Value::Null))).ok_or_else(|| ApiError::bad_request("산출물 범위의 필수 검수 정책이 필요해요."))?;
        let easgns = eligible_review_asgns(agg, dsc, at_ms, &asgns, &parties);
        let eids: HashSet<&str> = easgns.iter().map(|a| str_f(a, "id")).collect();
        let vdecs: Vec<Value> = decs.into_iter().filter(|e| str_f(e, "reviewRoundId") == sid && eids.contains(str_f(e, "assignmentId")) && validate_review_dec(pol, e).is_empty()).map(|mut e| {
            if str_f(&e, "value") == "approve-with-conditions" { if let Some(o) = e.as_object_mut() { o.insert("value".into(), json!("request-changes")); } }
            e
        }).collect();
        let app = evaluate_review_approval(pol, &vdecs);
        if !bool_f(&app, "approved") { return Err(bad_req_extra("이 제출본의 필수 검수 승인을 완료하세요.", "approval", app)); }
        let aaids: HashSet<&str> = easgns.iter().filter(|a| apids.contains(str_f(a, "partyId"))).map(|a| str_f(a, "id")).collect();
        if !vdecs.iter().any(|e| aaids.contains(str_f(e, "assignmentId")) && str_f(e, "value") == "approve") { return Err(ApiError::forbidden("이 제출본을 승인한 검수자만 승인을 확정할 수 있어요.")); }
        return Ok(());
    }
    let aasgns: Vec<&Value> = active_assignments(&asgns, at_ms).into_iter().filter(|a| str_f(a, "status") == "active" && apids.contains(str_f(a, "partyId"))).collect();
    if let Some(own) = aasgns.iter().find(|a| str_f(a, "id") == str_f(sub, "submittedByAssignmentId")) {
        if cur.is_none() && del.is_some_and(|d| !scope_contains(own.get("scope").unwrap_or(&Value::Null), d.get("scope").unwrap_or(&Value::Null))) {
            return Err(ApiError::forbidden("새 제출은 산출물 범위를 포함하는 현재 계정의 활성 역할로 등록하세요."));
        }
        return Ok(());
    }
    if cur.is_some() && matches!(st, "in-review" | "changes-requested") {
        if let Some(d) = del {
            let dsc = d.get("scope").unwrap_or(&Value::Null);
            let pols = get_arr(agg, "reviewPolicies");
            if let Some(pol) = pols.iter().filter(|p| scope_contains(p.get("scope").unwrap_or(&Value::Null), dsc)).max_by_key(|p| scope_depth(p.get("scope").unwrap_or(&Value::Null))) {
                let lanes = pol.get("lanes").and_then(Value::as_array).cloned().unwrap_or_default();
                if aasgns.iter().any(|a| scope_contains(a.get("scope").unwrap_or(&Value::Null), dsc) && lanes.iter().any(|l| str_vec(l, "eligibleAssignmentIds").iter().any(|id| id == str_f(a, "id")))) {
                    if st == "changes-requested" && !decs.iter().any(|e| str_f(e, "reviewRoundId") == sid && aasgns.iter().any(|a| str_f(a, "id") == str_f(e, "assignmentId")) && matches!(str_f(e, "value"), "request-changes" | "veto") && validate_review_dec(pol, e).is_empty()) {
                        return Err(ApiError::bad_request("이 제출본에 수정 요청 결정을 먼저 기록하세요."));
                    }
                    return Ok(());
                }
            }
        }
    }
    Err(ApiError::forbidden("제출자 또는 이 산출물 범위의 활성 검수자만 상태를 변경할 수 있어요."))
}

fn apply_upsert_submission(agg: &Value, cmd: &Value, actor_user_id: &str, at: &str) -> Result<Value, ApiError> {
    let raw = cmd.get("submission").filter(|v| v.is_object()).ok_or_else(|| ApiError::bad_request("submission이 필요해요."))?;
    assert_project_identity(agg, raw)?;
    let (subs, dels) = (get_arr(agg, "submissions"), get_arr(agg, "deliverables"));
    let (sid, cur, del) = (str_f(raw, "id"), find_by_id(&subs, str_f(raw, "id")), find_by_id(&dels, str_f(raw, "deliverableId")));
    if let Some(ev) = raw.get("sourceEvidence").filter(|v| !v.is_null()) {
        if cur.and_then(|c| c.get("sourceEvidence")) != Some(ev) {
            return Err(bad_req_extra("원고 사용 근거는 검증된 작업 제출 명령으로만 기록할 수 있어요.", "issues", json!(["submission-source-evidence-server-managed"])));
        }
    }
    let prior_refs = cur.map(|s| str_vec(s, "evidenceRefs")).unwrap_or_default();
    let cur_refs = str_vec(raw, "evidenceRefs");
    let (prev_r, cur_r): (Vec<&String>, Vec<&String>) = (prior_refs.iter().filter(|r| is_resub_ref(r)).collect(), cur_refs.iter().filter(|r| is_resub_ref(r)).collect());
    if (!prev_r.is_empty() || cur_refs.iter().any(|r| !is_valid_identity(r))) && prev_r != cur_r {
        return Err(ApiError::bad_request("재제출 근거는 저장된 원본을 유지해야 해요."));
    }
    let mut sub = raw.clone();
    if let Some(ce) = cur.and_then(|c| c.get("sourceEvidence")).filter(|v| !v.is_null()) {
        if sub.get("sourceEvidence").is_none_or(Value::is_null) { if let Some(o) = sub.as_object_mut() { o.insert("sourceEvidence".into(), ce.clone()); } }
    }
    assert_sub_actor(agg, &sub, actor_user_id, at)?;
    let mut iss = Vec::new();
    let act_aids: HashSet<String> = get_arr(agg, "assignments").into_iter().filter(|a| str_f(a, "status") == "active").map(|a| str_f(&a, "id").into()).collect();
    if del.is_none() { iss.push("submission-deliverable-missing".into()); }
    if !act_aids.contains(str_f(&sub, "submittedByAssignmentId")) { iss.push("submission-assignment-inactive".into()); }
    if sub.get("inputRevisionRefs").and_then(Value::as_array).is_none_or(Vec::is_empty) { iss.push("submission-input-revisions-missing".into()); }
    if let Some(c) = cur {
        let (cs, ns) = (str_f(c, "status"), str_f(&sub, "status"));
        let ok = match cs { "submitted" => matches!(ns, "in-review" | "superseded"), "in-review" => matches!(ns, "changes-requested" | "approved" | "superseded"), "changes-requested" | "approved" => ns == "superseded", _ => false };
        if cs != ns && !ok { iss.push(format!("illegal-submission-transition:{cs}:{ns}")); }
        if del.is_some_and(|d| opt_str(d, "currentSubmissionId") != Some(sid)) && ns != "superseded" { iss.push("submission-not-current".into()); }
        if !same_production_revision(&c["revisionRef"], &sub["revisionRef"]) { iss.push("submission-content-mutated".into()); }
    }
    if str_f(&sub, "status") == "approved" && str_vec(&sub, "evidenceRefs").is_empty() { iss.push("submission-approval-evidence-missing".into()); }
    fail_issues("제출본을 저장할 수 없어요.", iss)?;
    let d = del.ok_or_else(|| ApiError::bad_request("제출본의 산출물을 찾을 수 없어요."))?;
    let st = str_f(&sub, "status").to_string();
    let mut udel = d.clone();
    if let Some(o) = udel.as_object_mut() {
        if st == "superseded" {
            if opt_str(d, "currentSubmissionId") == Some(sid) { o.insert("currentSubmissionId".into(), Value::Null); }
            if opt_str(d, "approvedSubmissionId") == Some(sid) { o.insert("approvedSubmissionId".into(), Value::Null); }
        } else {
            o.insert("currentSubmissionId".into(), json!(sid));
            o.insert("approvedSubmissionId".into(), if st == "approved" { json!(sid) } else { Value::Null });
        }
    }
    let mut next = agg.clone();
    set_arr(&mut next, "submissions", upsert_by_id(&subs, sub));
    set_arr(&mut next, "deliverables", upsert_by_id(&dels, udel.clone()));
    if matches!(st.as_str(), "approved" | "changes-requested") && opt_str(&udel, "currentSubmissionId") == Some(sid) {
        let (did, dsc, empty) = (str_f(&udel, "id"), udel.get("scope").unwrap_or(&Value::Null), HashSet::new());
        let ntasks: Vec<Value> = get_arr(&next, "tasks").into_iter().map(|t| {
            if !str_vec(&t, "outputDeliverableIds").iter().any(|id| id == did) || !scope_contains(t.get("scope").unwrap_or(&Value::Null), dsc) { return t; }
            let tst = str_f(&t, "status");
            if st == "changes-requested" && matches!(tst, "internal-review" | "external-review" | "conditionally-approved" | "approved") {
                if let Ok(mut nt) = transition_task(&t, "changes-requested", &empty) {
                    if let Some(o) = nt.as_object_mut() { o.insert("statusChangedAt".into(), json!(at)); o.insert("completedAt".into(), Value::Null); }
                    return nt;
                }
            } else if st == "approved" && matches!(tst, "internal-review" | "external-review" | "conditionally-approved") && task_has_approved_outputs(&t, &next) {
                if let Ok(mut nt) = transition_task(&t, "approved", &empty) {
                    if let Some(o) = nt.as_object_mut() { o.insert("statusChangedAt".into(), json!(at)); if o.get("completedAt").is_none_or(Value::is_null) { o.insert("completedAt".into(), json!(at)); } }
                    return nt;
                }
            }
            t
        }).collect();
        set_arr(&mut next, "tasks", ntasks);
    }
    Ok(next)
}

fn role_lineage(role: &str) -> Option<&'static str> {
    match role { "story" => Some("narrative"), "thumbnail" | "lineart" | "background" | "color" => Some("visual"), "lettering" | "final" => Some("integrated"), _ => None }
}

fn apply_upsert_studio_link(agg: &Value, cmd: &Value, actor_user_id: &str, at: &str) -> Result<CommandResult, ApiError> {
    let link = cmd.get("link").filter(|v| v.is_object()).ok_or_else(|| ApiError::bad_request("link가 필요해요."))?;
    assert_project_identity(agg, link)?;
    let (asgns, parties, dels, subs, at_ms) = (get_arr(agg, "assignments"), get_arr(agg, "parties"), get_arr(agg, "deliverables"), get_arr(agg, "submissions"), parse_iso8601_ms(at).unwrap_or(0));
    let pids: HashSet<&str> = parties.iter().filter(|p| opt_str(p, "accountUserId") == Some(actor_user_id) && str_f(p, "status") == "active").map(|p| str_f(p, "id")).collect();
    let del = find_by_id(&dels, str_f(link, "deliverableId"));
    if !active_assignments(&asgns, at_ms).into_iter().any(|a| str_f(a, "id") == str_f(link, "linkedByAssignmentId") && str_f(a, "status") == "active" && pids.contains(str_f(a, "partyId")) && del.is_none_or(|d| scope_contains(a.get("scope").unwrap_or(&Value::Null), d.get("scope").unwrap_or(&Value::Null)))) {
        return Err(ApiError::forbidden("현재 사용자의 활동 기간과 산출물 범위에 맞는 활성 역할로만 원고를 연결할 수 있어요."));
    }
    let (mut iss, role, sub) = (Vec::new(), str_f(link, "documentRole"), find_by_id(&subs, str_f(link, "submissionId")));
    if str_f(link, "workId") != str_f(agg, "workId") { iss.push("studio-link-work-mismatch".into()); }
    if str_f(link, "studioDocumentRef").trim().is_empty() { iss.push("studio-link-document-ref-missing".into()); }
    if role_lineage(role) != Some(str_f(&link["studioRevisionRef"], "lineage")) { iss.push("studio-link-lineage-mismatch".into()); }
    if del.is_none() { iss.push("studio-link-deliverable-missing".into()); }
    if sub.is_none() { iss.push("studio-link-submission-missing".into()); }
    if let Some(s) = sub {
        if str_f(s, "deliverableId") != str_f(link, "deliverableId") { iss.push("studio-link-submission-deliverable-mismatch".into()); }
        if !same_production_revision(&s["revisionRef"], &link["studioRevisionRef"]) { iss.push("studio-link-submission-revision-mismatch".into()); }
    }
    if str_f(link, "status") == "approved" {
        if sub.map(|s| str_f(s, "status")) != Some("approved") { iss.push("studio-link-submission-not-approved".into()); }
        if del.and_then(|d| opt_str(d, "approvedSubmissionId")) != Some(str_f(link, "submissionId")) { iss.push("studio-link-deliverable-not-approved".into()); }
        if opt_str(link, "approvedAt").is_none() { iss.push("studio-link-approved-at-missing".into()); }
    } else if opt_str(link, "approvedAt").is_some() { iss.push("studio-link-approved-at-unexpected".into()); }
    fail_issues("Studio 원고 revision을 제작 산출물에 연결할 수 없어요.", iss)?;
    let links: Vec<Value> = get_arr(agg, "studioRevisionLinks").into_iter().map(|mut e| {
        if str_f(&e, "id") != str_f(link, "id") && str_f(&e, "status") != "superseded" && e.get("episodeId") == link.get("episodeId") && str_f(&e, "documentRole") == role && str_f(&e, "deliverableId") == str_f(link, "deliverableId") {
            if let Some(o) = e.as_object_mut() { o.insert("status".into(), json!("superseded")); }
        }
        e
    }).collect();
    let mut eps = get_arr(agg, "episodes");
    if let Some(ep_id) = opt_str(link, "episodeId").filter(|_| str_f(link, "status") == "approved") {
        for e in &mut eps {
            if str_f(e, "episodeId") == ep_id {
                let field = match role { "story" => "narrativeRevisionRef", "thumbnail" | "lineart" | "background" | "color" => "visualRevisionRef", _ => "integratedRevisionRef" };
                let nr = i64_f(e, "revision").unwrap_or(0) + 1;
                if let Some(o) = e.as_object_mut() { o.insert(field.into(), link["studioRevisionRef"].clone()); o.insert("revision".into(), json!(nr)); }
            }
        }
    }
    let mut next = agg.clone();
    set_arr(&mut next, "studioRevisionLinks", upsert_by_id(&links, link.clone()));
    set_arr(&mut next, "episodes", eps);
    let derived = opt_str(link, "episodeId").map(|ep_id| {
        let act: Vec<Value> = get_arr(&next, "studioRevisionLinks").into_iter().filter(|l| opt_str(l, "episodeId") == Some(ep_id) && str_f(l, "status") != "superseded").collect();
        let app: Vec<String> = act.iter().filter(|l| str_f(l, "status") == "approved").map(|l| str_f(l, "documentRole").into()).collect();
        let pend: Vec<String> = act.iter().filter(|l| str_f(l, "status") == "submitted").map(|l| str_f(l, "documentRole").into()).collect();
        json!({ "coverage": { "episodeId": ep_id, "expectedRoles": &app, "approvedRoles": &app, "pendingRoles": pend, "missingRoles": [], "activeLinks": act, "readyForIntegratedReview": act.iter().any(|l| str_f(l, "documentRole") == "final" && str_f(l, "status") == "approved") } })
    });
    Ok(CommandResult { aggregate: next, derived })
}

fn apply_submit_task_output(state: &CoreState, agg: &Value, cmd: &Value, actor_user_id: &str, at: &str) -> Result<CommandResult, ApiError> {
    let rev_num = cmd.pointer("/source/subject").filter(|v| v.is_object()).and_then(|subj| {
        let rhash = str_f(subj, "rootGraphHash");
        state.storage.list_revisions(actor_user_id, str_f(subj, "artifactId")).ok()
            .and_then(|revs| revs.iter().position(|r| r.id == str_f(subj, "revisionId") && r.root_graph_hash == rhash).map(|i| (i + 1) as i64))
    }).unwrap_or(1);
    apply_submit_task_output_with_rev(agg, cmd, actor_user_id, at, rev_num)
}

fn apply_submit_task_output_with_rev(agg: &Value, cmd: &Value, actor_user_id: &str, at: &str, rev_num: i64) -> Result<CommandResult, ApiError> {
    let (tasks, dels, subs, asgns, parties) = (get_arr(agg, "tasks"), get_arr(agg, "deliverables"), get_arr(agg, "submissions"), get_arr(agg, "assignments"), get_arr(agg, "parties"));
    let task = find_by_id(&tasks, str_f(cmd, "taskId")).ok_or_else(|| ApiError::bad_request("제출할 작업을 찾을 수 없어요."))?;
    let at_ms = parse_iso8601_ms(at).unwrap_or(0);
    let asgn = find_by_id(&asgns, str_f(cmd, "submittedByAssignmentId"));
    let party = asgn.and_then(|a| find_by_id(&parties, str_f(a, "partyId")));
    if asgn.is_none_or(|a| str_f(a, "status") != "active" || parse_iso8601_ms(str_f(a, "startsAt")).is_none_or(|s| s > at_ms) || opt_str(a, "endsAt").is_some_and(|e| parse_iso8601_ms(e).is_none_or(|em| em <= at_ms)) || !scope_contains(a.get("scope").unwrap_or(&Value::Null), task.get("scope").unwrap_or(&Value::Null)))
        || party.is_none_or(|p| str_f(p, "status") != "active" || opt_str(p, "accountUserId") != Some(actor_user_id)) {
        return Err(ApiError::forbidden("현재 계정의 담당 역할과 작업 범위를 확인해 주세요."));
    }
    if matches!(str_f(task, "status"), "conditionally-approved" | "approved" | "done" | "cancelled" | "out-of-scope") { return Err(ApiError::bad_request("승인·완료·취소·범위 밖 작업에는 새 제출을 등록할 수 없어요.")); }
    let sub_id = str_f(cmd, "submissionId");
    if !is_valid_identity(sub_id) { return Err(ApiError::bad_request("제출본 식별자가 올바르지 않아요.")); }
    if find_by_id(&subs, sub_id).is_some() || get_arr(agg, "reviewDecisions").iter().any(|d| str_f(d, "reviewRoundId") == sub_id) { return Err(conflict_msg("이미 사용한 제출 또는 산출물이에요.")); }
    let (role, lin) = (str_f(cmd, "documentRole"), role_lineage(str_f(cmd, "documentRole")).ok_or_else(|| ApiError::bad_request("지원하지 않는 문서 역할이에요."))?);
    let subj = cmd.pointer("/source/subject").filter(|v| v.is_object()).ok_or_else(|| ApiError::bad_request("source.subject가 필요해요."))?;
    let rhash = str_f(subj, "rootGraphHash");
    if i64_f(subj, "schemaVersion") != Some(1) || str_f(subj, "workId") != str_f(agg, "workId") || rhash.len() != 64 || !rhash.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f')) {
        return Err(ApiError::bad_request("완료된 저장 원고의 식별·이미지·페이지 연결을 확인한 뒤 제출하세요."));
    }
    let target = cmd.get("target").filter(|v| v.is_object()).ok_or_else(|| ApiError::bad_request("target이 필요해요."))?;
    let del_id = str_f(target, "deliverableId");
    if !is_valid_identity(del_id) { return Err(ApiError::bad_request("deliverableId가 올바르지 않아요.")); }
    let del = if str_f(target, "kind") == "existing" {
        let d = find_by_id(&dels, del_id).ok_or_else(|| ApiError::bad_request("대상 산출물을 찾을 수 없어요."))?;
        if !str_vec(task, "outputDeliverableIds").iter().any(|id| id == del_id) { return Err(ApiError::bad_request("작업 출력 산출물과 일치하지 않아요.")); }
        d.clone()
    } else {
        if find_by_id(&dels, del_id).is_some() || tasks.iter().any(|t| str_vec(t, "outputDeliverableIds").iter().any(|id| id == del_id)) { return Err(conflict_msg("이미 사용한 제출 또는 산출물이에요.")); }
        let crit = str_vec(target, "completionCriteria");
        if str_f(target, "type").trim().is_empty() || str_f(target, "expectedFormat").trim().is_empty() || crit.is_empty() { return Err(ApiError::bad_request("새 산출물 정의가 완전하지 않아요.")); }
        json!({ "id": del_id, "projectId": str_f(agg, "projectId"), "scope": task["scope"], "type": str_f(target, "type"), "expectedFormat": str_f(target, "expectedFormat"), "completionCriteria": crit, "currentSubmissionId": null, "approvedSubmissionId": null })
    };
    let inputs_cfg = cmd.get("inputs").filter(|v| v.is_object()).ok_or_else(|| ApiError::bad_request("inputs가 필요해요."))?;
    let inputs: Vec<Value> = match str_f(inputs_cfg, "mode") {
        "initial-capture" => {
            if !str_vec(task, "dependencyTaskIds").is_empty() || !str_vec(task, "outputDeliverableIds").is_empty() || !task.get("inputRevisionRefs").and_then(Value::as_array).is_none_or(Vec::is_empty) {
                return Err(ApiError::bad_request("이 작업의 기준 원고를 고정해 주세요."));
            }
            let isubj = inputs_cfg.pointer("/source/subject").ok_or_else(|| ApiError::bad_request("초기 캡처 정보가 필요해요."))?;
            vec![json!({ "id": str_f(isubj, "revisionId"), "lineage": "integrated", "revision": rev_num, "digest": format!("sha256:{}", str_f(isubj, "rootGraphHash")), "createdAt": at })]
        }
        "approved-dependencies" => {
            let (mut refs, mut seen) = (Vec::new(), HashSet::new());
            for did in str_vec(task, "dependencyTaskIds") {
                let dep = find_by_id(&tasks, &did).filter(|d| matches!(str_f(d, "status"), "approved" | "done") && task_has_approved_outputs(d, agg)).ok_or_else(|| ApiError::bad_request("선행 공정이 승인 완료되지 않았어요."))?;
                for od in str_vec(dep, "outputDeliverableIds") {
                    let s = find_by_id(&dels, &od).and_then(|d| opt_str(d, "approvedSubmissionId")).and_then(|id| find_by_id(&subs, id)).ok_or_else(|| ApiError::bad_request("선행 승인 제출본을 찾을 수 없어요."))?;
                    if seen.insert(production_revision_key(&s["revisionRef"])) { refs.push(s["revisionRef"].clone()); }
                }
            }
            refs
        }
        _ => task.get("inputRevisionRefs").and_then(Value::as_array).cloned().unwrap_or_default(),
    };
    if inputs.is_empty() { return Err(ApiError::bad_request("이 작업의 기준 원고를 고정해 주세요.")); }
    let sel = cmd.get("selection").filter(|v| v.is_object()).ok_or_else(|| ApiError::bad_request("selection이 필요해요."))?;
    let smode = str_f(sel, "mode");
    let pages: Vec<Value> = if smode == "document" { vec![json!({ "pageId": format!("page:{}", str_f(subj, "revisionId")), "ordinal": 0, "sha256": rhash, "frameIds": [] })] }
    else { sel.get("pages").and_then(Value::as_array).cloned().unwrap_or_default().into_iter().map(|p| json!({ "pageId": str_f(&p, "pageId"), "ordinal": i64_f(&p, "ordinal").unwrap_or(0), "sha256": rhash, "frameIds": p.get("frameIds").cloned().unwrap_or_else(|| json!([])) })).collect() };
    if pages.is_empty() { return Err(ApiError::bad_request("선택된 페이지가 비어 있어요.")); }
    let sub = json!({
        "id": sub_id, "projectId": str_f(agg, "projectId"), "deliverableId": del_id,
        "revisionRef": { "id": str_f(subj, "revisionId"), "lineage": lin, "revision": rev_num, "digest": format!("sha256:{rhash}"), "createdAt": at, "productionSubmissionId": sub_id },
        "submittedByAssignmentId": str_f(cmd, "submittedByAssignmentId"), "submittedAt": at, "status": "submitted",
        "inputRevisionRefs": &inputs, "evidenceRefs": [],
        "sourceEvidence": { "version": 1, "kind": "studio-review-capture", "taskId": str_f(task, "id"), "scope": del["scope"], "documentRole": role, "subject": subj, "sourceServerRevision": rev_num, "captureSequence": 1, "selectionMode": smode, "pages": pages },
    });
    let mut nt = task.clone();
    let mut outs = str_vec(task, "outputDeliverableIds");
    if !outs.iter().any(|id| id == del_id) { outs.push(del_id.into()); }
    if let Some(o) = nt.as_object_mut() { o.insert("inputRevisionRefs".into(), Value::Array(inputs)); o.insert("outputDeliverableIds".into(), json!(outs)); }
    let mut udel = del;
    if let Some(o) = udel.as_object_mut() { o.insert("currentSubmissionId".into(), json!(sub_id)); o.insert("approvedSubmissionId".into(), Value::Null); }
    let mut next = agg.clone();
    set_arr(&mut next, "tasks", upsert_by_id(&tasks, nt));
    set_arr(&mut next, "deliverables", upsert_by_id(&dels, udel));
    set_arr(&mut next, "submissions", upsert_by_id(&subs, sub));
    Ok(CommandResult::with_derived(next, json!({ "deliverableId": del_id, "submissionId": sub_id })))
}

pub fn apply_resubmit_for_review(
    agg: &Value, cmd: &Value, actor_user_id: &str, at: &str, access: WorkAccess,
    apply_step: impl Fn(&Value, &Value) -> Result<Value, ApiError>,
) -> Result<CommandResult, ApiError> {
    if !access.edit || !access.comment { return Err(ApiError::forbidden("원고를 편집하고 검수를 요청할 권한이 필요해요.")); }
    let (subs, dels) = (get_arr(agg, "submissions"), get_arr(agg, "deliverables"));
    let prev = find_by_id(&subs, str_f(cmd, "previousSubmissionId")).ok_or_else(|| ApiError::bad_request("재제출할 원고를 찾을 수 없어요."))?.clone();
    let del = find_by_id(&dels, str_f(&prev, "deliverableId")).ok_or_else(|| ApiError::bad_request("재제출할 산출물을 찾을 수 없어요."))?.clone();
    if opt_str(&del, "currentSubmissionId") != Some(str_f(&prev, "id")) || str_f(&prev, "status") != "changes-requested" {
        return Err(ApiError::bad_request("현재 산출물의 수정 요청 제출본에서만 재제출할 수 있어요."));
    }
    if prev.get("sourceEvidence").is_some_and(|v| !v.is_null()) { return Err(ApiError::bad_request("고정 원고는 작업물 제출에서 재제출하세요.")); }
    let mut sup = prev.clone();
    if let Some(o) = sup.as_object_mut() { o.insert("status".into(), json!("superseded")); }
    assert_sub_actor(agg, &sup, actor_user_id, at)?;
    let cuts = str_vec(cmd, "changedCutIds");
    if cuts.is_empty() { return Err(ApiError::bad_request("산출물 범위에서 수정한 컷을 선택하세요.")); }
    let next_rev = subs.iter().filter(|s| str_f(s, "deliverableId") == str_f(&del, "id")).filter_map(|s| s.pointer("/revisionRef/revision").and_then(Value::as_i64)).max().unwrap_or(1) + 1;
    fn strip_rev_suffix(id: &str) -> &str {
        id.rsplit_once("-r").filter(|(_, n)| !n.is_empty() && n.bytes().all(|b| b.is_ascii_digit())).map_or(id, |(s, _)| s)
    }
    let (nsid, nrid) = (format!("{}-r{next_rev}", strip_rev_suffix(str_f(&prev, "id"))), format!("{}-r{next_rev}", strip_rev_suffix(str_f(&prev["revisionRef"], "id"))));
    if find_by_id(&subs, &nsid).is_some() || get_arr(agg, "reviewDecisions").iter().any(|d| str_f(d, "reviewRoundId") == nsid) {
        return Err(ApiError::bad_request("같은 식별자의 제출본 또는 검수 기록이 이미 있어요."));
    }
    let note = str_f(cmd, "resolutionNote").trim();
    let mut evs = vec![format!("resubmit-prev:{}", str_f(&prev, "id")), format!("resubmit-changed-cuts:{}", cuts.join(",")), format!("resubmit-resolved-reqs:{}", str_vec(cmd, "resolveClarificationIds").join(",")), "resubmit-open-reqs:".into()];
    if !note.is_empty() { evs.push(format!("resubmit-note:{}", percent_encode_component(note))); }
    let dig = stable_production_fingerprint(&json!({ "nextSubmissionId": &nsid, "nextRevision": &nrid, "changedCutIds": cuts, "at": at }));
    let next_sub = json!({
        "id": &nsid, "projectId": str_f(agg, "projectId"), "deliverableId": str_f(&del, "id"),
        "revisionRef": { "id": &nrid, "lineage": str_f(&prev["revisionRef"], "lineage"), "revision": next_rev, "digest": dig, "createdAt": at },
        "submittedByAssignmentId": str_f(cmd, "submittedByAssignmentId"), "submittedAt": at, "status": "in-review",
        "inputRevisionRefs": prev["inputRevisionRefs"], "evidenceRefs": evs,
    });
    let linked: Vec<Value> = get_arr(agg, "tasks").into_iter().filter(|t| str_vec(t, "outputDeliverableIds").iter().any(|id| id == str_f(&del, "id")) && scope_contains(t.get("scope").unwrap_or(&Value::Null), del.get("scope").unwrap_or(&Value::Null)) && str_f(t, "status") == "changes-requested" && task_has_dep_inputs(t, agg)).collect();
    let mut cur = agg.clone();
    let rset: HashSet<String> = str_vec(cmd, "resolveClarificationIds").into_iter().collect();
    for mut cl in get_arr(agg, "clarifications") {
        if rset.contains(str_f(&cl, "id")) && matches!(str_f(&cl, "status"), "open" | "answered") {
            if let Some(o) = cl.as_object_mut() {
                o.insert("status".into(), json!("decision-recorded"));
                if o.get("answer").is_none_or(Value::is_null) { o.insert("answer".into(), json!(if note.is_empty() { "수정본 반영 후 재제출 완료" } else { note })); }
                o.insert("updatedAt".into(), json!(at));
            }
            let next_clars = upsert_by_id(&get_arr(&cur, "clarifications"), cl);
            set_arr(&mut cur, "clarifications", next_clars);
        }
    }
    for mut t in linked.clone() {
        if let Some(o) = t.as_object_mut() { o.insert("status".into(), json!("in-progress")); o.insert("statusChangedAt".into(), json!(at)); }
        cur = apply_step(&cur, &json!({ "type": "upsert-task", "task": t }))?;
    }
    let mut sub0 = next_sub.clone();
    if let Some(o) = sub0.as_object_mut() { o.insert("status".into(), json!("submitted")); }
    cur = apply_step(&cur, &json!({ "type": "upsert-submission", "submission": sub0 }))?;
    cur = apply_step(&cur, &json!({ "type": "upsert-submission", "submission": sup }))?;
    cur = apply_step(&cur, &json!({ "type": "upsert-submission", "submission": next_sub }))?;
    for mut t in linked {
        if let Some(o) = t.as_object_mut() { o.insert("status".into(), json!("internal-review")); o.insert("statusChangedAt".into(), json!(at)); }
        cur = apply_step(&cur, &json!({ "type": "upsert-task", "task": t }))?;
    }
    Ok(CommandResult::with_derived(cur, json!({ "submissionId": nsid })))
}
