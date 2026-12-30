#![forbid(unsafe_code)]
//! 작업·운영·일정·자동화·상업 계약(8종)·거버넌스·리스크 도메인 커맨드 구현.

use std::collections::HashSet;
use serde_json::{json, Map, Value};

use super::commands_planning_collab::{
    apply_episode_command, apply_planning_record, evaluate_release_readiness,
    preflight_credit_manifest, validate_production_risk,
};
use super::ledger::stable_production_fingerprint;
use super::project_aggregate::{
    actor_party_id, assert_assignment_can_act, assert_project_identity, bad_req_extra, bool_f,
    conflict_extra, conflict_msg, derive_critical_path_schedule, detect_task_dependency_cycles,
    duplicate_ids, f64_f, fail_issues, find_by_id, get_arr, i64_f, is_valid_cover_url,
    is_valid_currency, is_valid_digest, is_valid_iso, is_valid_timezone, normalize_task_timing,
    opt_str, production_schedule_readiness, scope_key, set_arr, str_f, str_vec, upsert_by_id,
    CommandResult,
};
use super::projects_and_reviews::evaluate_automation_rule;
use crate::crypto::parse_iso8601_ms;
use crate::security_middleware::ApiError;

pub fn handle_ops_governance_command(
    agg: &Value, cmd: &Value, actor_user_id: &str, at: &str,
) -> Result<Option<CommandResult>, ApiError> {
    match str_f(cmd, "type") {
        "upsert-task" => Ok(Some(apply_upsert_task(agg, cmd, at)?)),
        "upsert-task-batch" => Ok(Some(apply_upsert_task_batch(agg, cmd)?)),
        "upsert-episode-operations" => Ok(Some(apply_episode_operations(agg, cmd, actor_user_id, at)?)),
        "upsert-operations-record" => Ok(Some(apply_operations_record(agg, cmd, at)?)),
        "apply-automation-execution" => Ok(Some(apply_automation_execution(agg, cmd, at)?)),
        "apply-schedule-scenario" => Ok(Some(apply_schedule_scenario(agg, cmd, at)?)),
        "set-board-order" => Ok(Some(apply_set_board_order(agg, cmd)?)),
        "set-project-cover" => Ok(Some(apply_set_project_cover(agg, cmd)?)),
        "rebaseline-task" => Ok(Some(apply_rebaseline_task(agg, cmd, at)?)),
        "upsert-commercial-record" => {
            let rec = cmd.get("record").ok_or_else(|| ApiError::bad_request("상업 레코드가 필요해요."))?;
            Ok(Some(CommandResult::agg(apply_commercial_record(agg, rec, actor_user_id)?)))
        }
        "upsert-change-request" => Ok(Some(apply_change_request(agg, cmd)?)),
        "publish-scope-package" => Ok(Some(apply_publish_scope_package(agg, cmd)?)),
        "amend-scope-package" => Ok(Some(apply_amend_scope_package(agg, cmd)?)),
        "upsert-contribution" => Ok(Some(apply_upsert_contribution(agg, cmd, actor_user_id)?)),
        "upsert-credit-manifest" => Ok(Some(apply_credit_manifest(agg, cmd)?)),
        "upsert-rights-interest" => Ok(Some(apply_rights_interest(agg, cmd)?)),
        "upsert-compensation-plan" => Ok(Some(apply_compensation_plan(agg, cmd)?)),
        "upsert-risk" => Ok(Some(apply_upsert_risk(agg, cmd)?)),
        "transition-risk" => Ok(Some(apply_transition_risk(agg, cmd, at)?)),
        "upsert-risk-response" => Ok(Some(apply_upsert_risk_response(agg, cmd)?)),
        "transition-risk-response" => Ok(Some(apply_transition_risk_response(agg, cmd, at)?)),
        "suppress-risk-signal" => Ok(Some(apply_suppress_risk_signal(agg, cmd, actor_user_id, at)?)),
        "update-risk-policy" => Ok(Some(apply_update_risk_policy(agg, cmd)?)),
        "evaluate-risks" => Ok(Some(CommandResult::agg(agg.clone()))),
        _ => Ok(None),
    }
}

fn upsert_field(agg: &Value, key: &str, item: Value) -> Value {
    let mut next = agg.clone();
    let mut items = get_arr(agg, key);
    upsert_by_id_in_place(&mut items, item);
    set_arr(&mut next, key, items);
    next
}

fn upsert_by_id_in_place(items: &mut Vec<Value>, value: Value) {
    let tid = str_f(&value, "id");
    if let Some(slot) = items.iter_mut().find(|e| str_f(e, "id") == tid) {
        *slot = value;
    } else {
        items.push(value);
    }
}

fn arr_slice<'a>(v: &'a Value, k: &str) -> &'a [Value] {
    v.get(k).and_then(Value::as_array).map(Vec::as_slice).unwrap_or(&[])
}

// --- 작업 · 회차 운영 · 보드 · 표지 · 재기준화 ---
fn assert_batch_preconditions(agg: &Value, tasks: &[Value], expected: &[Value]) -> Result<(), ApiError> {
    let (td, ed) = (duplicate_ids(tasks), duplicate_ids(expected));
    if !td.is_empty() || !ed.is_empty() {
        return Err(ApiError::new(400, json!({ "statusCode": 400, "error": "Bad Request", "message": "작업 묶음에 중복 식별자가 있어요.", "taskDuplicates": td, "expectedDuplicates": ed })));
    }
    if expected.is_empty() { return Ok(()); }
    let uids: HashSet<&str> = tasks.iter().map(|t| str_f(t, "id")).collect();
    let unrel: Vec<&str> = expected.iter().map(|t| str_f(t, "id")).filter(|id| !uids.contains(id)).collect();
    if !unrel.is_empty() { return Err(bad_req_extra("비교할 작업은 같은 작업 묶음에 포함되어야 해요.", "taskIds", json!(unrel))); }
    let cur = get_arr(agg, "tasks");
    let mut conflicts = Vec::new();
    for exp in expected {
        assert_project_identity(agg, exp)?;
        let eid = str_f(exp, "id");
        if !find_by_id(&cur, eid).is_some_and(|c| stable_production_fingerprint(c) == stable_production_fingerprint(exp)) { conflicts.push(eid.to_string()); }
    }
    if !conflicts.is_empty() { return Err(conflict_extra("다른 변경이 감지되어 작업 묶음을 안전하게 적용하지 않았어요.", "taskIds", json!(conflicts))); }
    Ok(())
}

fn apply_upsert_task(agg: &Value, cmd: &Value, at: &str) -> Result<CommandResult, ApiError> {
    let task = cmd.get("task").filter(|v| v.is_object()).ok_or_else(|| ApiError::bad_request("task가 필요해요."))?;
    assert_project_identity(agg, task)?;
    let tasks = upsert_by_id(&get_arr(agg, "tasks"), normalize_task_timing(agg, task, at));
    let cyc = detect_task_dependency_cycles(&tasks);
    if !cyc.is_empty() { return Err(bad_req_extra("작업 의존성에 순환이 있어요.", "cycles", json!(cyc))); }
    let mut next = agg.clone();
    set_arr(&mut next, "tasks", tasks);
    Ok(CommandResult::agg(next))
}

fn apply_upsert_task_batch(agg: &Value, cmd: &Value) -> Result<CommandResult, ApiError> {
    let tasks = arr_slice(cmd, "tasks");
    if tasks.is_empty() { return Err(ApiError::bad_request("tasks 배열이 비어 있어요.")); }
    let expected = arr_slice(cmd, "expectedTasks");
    assert_batch_preconditions(agg, tasks, expected)?;
    let absent = str_vec(cmd, "expectedAbsentTaskIds");
    if absent.iter().collect::<HashSet<_>>().len() != absent.len() || absent.iter().any(|id| !tasks.iter().any(|t| str_f(t, "id") == id)) {
        return Err(ApiError::bad_request("새 작업 사전 조건이 올바르지 않아요."));
    }
    let mut cur = get_arr(agg, "tasks");
    if absent.iter().any(|id| cur.iter().any(|t| str_f(t, "id") == id)) { return Err(conflict_msg("같은 작업이 이미 저장됐어요. 최신 작업을 확인하세요.")); }
    for t in tasks { assert_project_identity(agg, t)?; upsert_by_id_in_place(&mut cur, t.clone()); }
    let cyc = detect_task_dependency_cycles(&cur);
    if !cyc.is_empty() { return Err(bad_req_extra("작업 묶음의 의존성에 순환이 있어요.", "cycles", json!(cyc))); }
    let mut next = agg.clone();
    set_arr(&mut next, "tasks", cur);
    Ok(CommandResult::with_derived(next, json!({ "taskCount": tasks.len() })))
}

fn apply_episode_operations(agg: &Value, cmd: &Value, actor_user_id: &str, at: &str) -> Result<CommandResult, ApiError> {
    let (wf_rev, exp_wf) = (agg.pointer("/workflowProfile/revision").and_then(Value::as_i64), i64_f(cmd, "expectedWorkflowRevision"));
    if (wf_rev.is_some() || exp_wf.is_some()) && Some(wf_rev.unwrap_or(0)) != exp_wf { return Err(conflict_msg("제작 공정이 변경됐어요. 최신 설정에서 일정을 다시 확인하세요.")); }
    let (ep_id, ep, plan) = (str_f(cmd, "episodeId"), cmd.get("episode").filter(|v| !v.is_null()), cmd.get("episodePlan").filter(|v| !v.is_null()));
    let c_tasks = arr_slice(cmd, "tasks");
    if ep.is_none() && plan.is_none() && c_tasks.is_empty() { return Err(ApiError::bad_request("회차 운영 명령에 저장할 내용이 없어요.")); }
    if ep.is_some_and(|e| str_f(e, "episodeId") != ep_id) || plan.is_some_and(|p| str_f(p, "episodeId") != ep_id) { return Err(ApiError::bad_request("회차 식별자가 일치하지 않아요.")); }
    let mut next = agg.clone();
    if let Some(e) = ep { next = apply_episode_command(&next, e)?; }
    if !get_arr(&next, "episodes").iter().any(|e| str_f(e, "episodeId") == ep_id) { return Err(ApiError::bad_request("운영 일정을 저장할 회차가 없어요.")); }
    if let Some(p) = plan { next = apply_planning_record(&next, &json!({ "kind": "episode-plan", "value": p }), actor_user_id)?; }
    let mut tasks = get_arr(&next, "tasks");
    let mut probe = next.clone();
    for t in c_tasks {
        assert_project_identity(&next, t)?;
        if t.pointer("/scope/kind").and_then(Value::as_str) != Some("episode") || t.pointer("/scope/id").and_then(Value::as_str) != Some(ep_id) {
            return Err(ApiError::bad_request("회차 운영 작업의 범위가 대상 회차와 일치하지 않아요."));
        }
        set_arr(&mut probe, "tasks", tasks);
        let normalized = normalize_task_timing(&probe, t, at);
        tasks = probe.as_object_mut().and_then(|o| o.remove("tasks")).and_then(|v| match v { Value::Array(a) => Some(a), _ => None }).unwrap_or_default();
        upsert_by_id_in_place(&mut tasks, normalized);
    }
    let cyc = detect_task_dependency_cycles(&tasks);
    if !cyc.is_empty() { return Err(bad_req_extra("회차 공정 의존성에 순환이 있어요.", "cycles", json!(cyc))); }
    set_arr(&mut next, "tasks", tasks);
    let rel = ep.and_then(|e| opt_str(e, "plannedReleaseAt").map(str::to_string))
        .or_else(|| get_arr(&next, "episodes").into_iter().find(|e| str_f(e, "episodeId") == ep_id).and_then(|e| opt_str(&e, "plannedReleaseAt").map(str::to_string)))
        .or_else(|| c_tasks.iter().find(|t| str_f(t, "processKey") == "publication").and_then(|t| opt_str(t, "dueAt").map(str::to_string)));
    Ok(CommandResult::with_derived(next, json!({ "episodeId": ep_id, "taskCount": c_tasks.len(), "releaseAt": rel })))
}

fn validate_ops_record(agg: &Value, kind: &str, v: &Value, now_ms: i64) -> Vec<String> {
    let mut iss = Vec::new();
    if str_f(v, "projectId") != str_f(agg, "projectId") { iss.push("operations-project-mismatch".into()); }
    let asgns = get_arr(agg, "assignments");
    let has_a = |id: &str| asgns.iter().any(|a| str_f(a, "id") == id);
    match kind {
        "resource-calendar" => {
            if !has_a(str_f(v, "assignmentId")) { iss.push("calendar-assignment-missing".into()); }
            if !f64_f(v, "weeklyHours").is_some_and(|h| h > 0.0 && h <= 168.0) { iss.push("calendar-weekly-hours-invalid".into()); }
            if !f64_f(v, "dailyHours").is_some_and(|h| h > 0.0 && h <= 24.0) { iss.push("calendar-daily-hours-invalid".into()); }
            let wd: Vec<i64> = v.get("workingWeekdays").and_then(Value::as_array).map(|a| a.iter().filter_map(Value::as_i64).collect()).unwrap_or_default();
            if wd.iter().collect::<HashSet<_>>().len() != wd.len() || wd.iter().any(|&d| !(0..=6).contains(&d)) { iss.push("calendar-weekdays-invalid".into()); }
            for ex in arr_slice(v, "exceptions") {
                if !parse_iso8601_ms(str_f(ex, "startsAt")).zip(parse_iso8601_ms(str_f(ex, "endsAt"))).is_some_and(|(s, e)| e > s) { iss.push(format!("calendar-exception-invalid:{}", str_f(ex, "id"))); }
            }
        }
        "schedule-baseline" => {
            if !has_a(str_f(v, "createdByAssignmentId")) { iss.push("baseline-creator-missing".into()); }
            let tids: HashSet<String> = get_arr(agg, "tasks").into_iter().map(|t| str_f(&t, "id").into()).collect();
            if v.get("items").and_then(Value::as_array).is_some_and(|a| a.iter().any(|i| !tids.contains(str_f(i, "taskId")))) { iss.push("baseline-task-missing".into()); }
        }
        "release-plan" => {
            if !get_arr(agg, "episodes").iter().any(|e| str_f(e, "episodeId") == str_f(v, "episodeId")) { iss.push("release-episode-missing".into()); }
            let (rq, ps) = (str_vec(v, "requiredCheckKeys"), str_vec(v, "passedCheckKeys"));
            if rq.iter().collect::<HashSet<_>>().len() != rq.len() || ps.iter().collect::<HashSet<_>>().len() != ps.len() { iss.push("release-checks-duplicate".into()); }
            if str_f(v, "status") == "scheduled" && (opt_str(v, "scheduledAt").is_none() || !bool_f(&evaluate_release_readiness(agg, v), "ready")) { iss.push("release-not-ready-for-schedule".into()); }
        }
        "external-review-access" => {
            if !str_vec(v, "permissions").iter().any(|p| p == "view") { iss.push("external-review-view-required".into()); }
            if !str_f(v, "tokenDigest").starts_with("sha256:") { iss.push("external-review-token-digest-invalid".into()); }
            if !parse_iso8601_ms(str_f(v, "expiresAt")).is_some_and(|e| e > now_ms) { iss.push("external-review-expiry-invalid".into()); }
            if !has_a(str_f(v, "createdByAssignmentId")) { iss.push("external-review-creator-missing".into()); }
            let sids: HashSet<String> = get_arr(agg, "submissions").into_iter().map(|s| str_f(&s, "id").into()).collect();
            if str_vec(v, "submissionIds").iter().any(|id| !sids.contains(id)) { iss.push("external-review-submission-missing".into()); }
        }
        "automation-rule" => {
            if str_f(v, "name").trim().is_empty() { iss.push("automation-name-missing".into()); }
            if v.get("actions").and_then(Value::as_array).is_none_or(Vec::is_empty) { iss.push("automation-actions-missing".into()); }
            if !has_a(str_f(v, "createdByAssignmentId")) { iss.push("automation-creator-missing".into()); }
        }
        "notification-policy" => {
            if !asgns.iter().any(|a| str_f(a, "id") == str_f(v, "assignmentId") && str_f(a, "status") == "active") { iss.push("notification-policy-assignment-missing".into()); }
            if get_arr(agg, "notificationPolicies").iter().any(|p| str_f(p, "assignmentId") == str_f(v, "assignmentId") && str_f(p, "id") != str_f(v, "id")) { iss.push("notification-policy-assignment-duplicate".into()); }
            let chs = str_vec(v, "channels");
            if chs.is_empty() || chs.iter().collect::<HashSet<_>>().len() != chs.len() { iss.push("notification-policy-channels-invalid".into()); }
            if v.get("quietHoursStart").is_none_or(Value::is_null) != v.get("quietHoursEnd").is_none_or(Value::is_null) { iss.push("notification-policy-quiet-hours-incomplete".into()); }
            if opt_str(v, "timezone").is_some_and(|tz| !is_valid_timezone(tz)) { iss.push("notification-policy-timezone-invalid".into()); }
        }
        "notification" => { if opt_str(v, "assignmentId").is_some_and(|id| !has_a(id)) { iss.push("notification-assignment-missing".into()); } }
        "saved-view" => {
            if str_f(v, "name").trim().is_empty() { iss.push("saved-view-name-missing".into()); }
            if opt_str(v, "ownerAssignmentId").is_some_and(|id| !has_a(id)) { iss.push("saved-view-owner-missing".into()); }
            let (cols, wids) = (str_vec(v, "columns"), str_vec(v, "dashboardWidgets"));
            if cols.iter().collect::<HashSet<_>>().len() != cols.len() || wids.iter().collect::<HashSet<_>>().len() != wids.len() { iss.push("saved-view-duplicate-layout-item".into()); }
        }
        _ => iss.push("operations-unknown-kind".into()),
    }
    iss
}

fn apply_operations_record(agg: &Value, cmd: &Value, at: &str) -> Result<CommandResult, ApiError> {
    let rec = cmd.get("record").filter(|v| v.is_object()).ok_or_else(|| ApiError::bad_request("운영 레코드가 필요해요."))?;
    let (kind, val) = (str_f(rec, "kind"), rec.get("value").ok_or_else(|| ApiError::bad_request("운영 레코드 값이 필요해요."))?);
    if let Some(exp) = cmd.get("expectedNotificationPolicy") {
        if kind != "notification-policy" { return Err(ApiError::bad_request("notification_expectation_wrong_record")); }
        let ms: Vec<Value> = get_arr(agg, "notificationPolicies").into_iter().filter(|p| str_f(p, "assignmentId") == str_f(val, "assignmentId")).collect();
        if ms.len() > 1 || ms.first().unwrap_or(&Value::Null) != exp { return Err(conflict_msg("notification_policy_changed")); }
    }
    let now_ms = parse_iso8601_ms(at).unwrap_or(0);
    fail_issues("제작 운영 기록을 저장할 수 없어요.", validate_ops_record(agg, kind, val, now_ms))?;
    match kind {
        "resource-calendar" => { let n = upsert_field(agg, "resourceCalendars", val.clone()); let s = derive_critical_path_schedule(&n, now_ms); Ok(CommandResult::with_derived(n, json!({ "schedule": s }))) }
        "schedule-baseline" => {
            let mut cur = get_arr(agg, "scheduleBaselines");
            if bool_f(val, "active") { for b in &mut cur { if let Some(o) = b.as_object_mut() { o.insert("active".into(), json!(false)); } } }
            let mut n = agg.clone(); set_arr(&mut n, "scheduleBaselines", upsert_by_id(&cur, val.clone())); Ok(CommandResult::agg(n))
        }
        "release-plan" => { let n = upsert_field(agg, "releasePlans", val.clone()); let r = evaluate_release_readiness(&n, val); Ok(CommandResult::with_derived(n, json!({ "readiness": r }))) }
        "external-review-access" => Ok(CommandResult::agg(upsert_field(agg, "externalReviewAccesses", val.clone()))),
        "automation-rule" => { let n = upsert_field(agg, "automationRules", val.clone()); let m = evaluate_automation_rule(&n, val, now_ms); Ok(CommandResult::with_derived(n, json!({ "matches": m }))) }
        "notification-policy" => Ok(CommandResult::agg(upsert_field(agg, "notificationPolicies", val.clone()))),
        "notification" => Ok(CommandResult::agg(upsert_field(agg, "notifications", val.clone()))),
        "saved-view" => Ok(CommandResult::agg(upsert_field(agg, "savedViews", val.clone()))),
        _ => Err(ApiError::bad_request("지원하지 않는 운영 레코드 종류예요.")),
    }
}

fn auto_hash(text: &str) -> String {
    let f = |seed: u32| text.encode_utf16().fold(seed, |h, u| (h ^ u32::from(u)).wrapping_mul(0x0100_0193));
    format!("{:08x}{:08x}", f(0x811c_9dc5), f(0x9e37_79b9))
}

fn apply_automation_execution(agg: &Value, cmd: &Value, at: &str) -> Result<CommandResult, ApiError> {
    let (tasks, notifs, rules) = (arr_slice(cmd, "tasks"), arr_slice(cmd, "notifications"), arr_slice(cmd, "evaluatedRules"));
    if rules.is_empty() || rules.len() > 50 || tasks.len() > 100 || notifs.len() > 500 || !duplicate_ids(rules).is_empty() {
        return Err(ApiError::bad_request("automation_execution_limit"));
    }
    let eval_iso = opt_str(&rules[0], "lastEvaluatedAt").ok_or_else(|| conflict_msg("automation_preview_expired"))?;
    let (srv_ms, ev_ms) = (parse_iso8601_ms(at).unwrap_or(0), parse_iso8601_ms(eval_iso).ok_or_else(|| conflict_msg("automation_preview_expired"))?);
    if !(-30_000..=300_000).contains(&(srv_ms - ev_ms)) || rules.iter().any(|r| opt_str(r, "lastEvaluatedAt") != Some(eval_iso) || opt_str(r, "updatedAt") != Some(eval_iso)) {
        return Err(conflict_msg("automation_preview_expired"));
    }
    let (stored, pid) = (get_arr(agg, "automationRules"), str_f(agg, "projectId"));
    let act_a: HashSet<String> = get_arr(agg, "assignments").into_iter().filter(|a| str_f(a, "status") == "active").map(|a| str_f(&a, "id").into()).collect();
    let mut active_rules: Vec<&Value> = Vec::with_capacity(rules.len());
    for r in rules {
        let sr = find_by_id(&stored, str_f(r, "id")).filter(|sr| bool_f(sr, "enabled")).ok_or_else(|| conflict_msg("automation_rule_changed"))?;
        let acts = arr_slice(sr, "actions");
        if str_f(sr, "projectId") != pid || !act_a.contains(str_f(sr, "createdByAssignmentId")) || acts.len() > 20 || acts.iter().any(|a| str_vec(a, "assignmentIds").iter().any(|id| !act_a.contains(id))) {
            return Err(ApiError::bad_request("automation_execution_not_safe"));
        }
        active_rules.push(sr);
    }
    let (mut exp_t, mut exp_n, mut exp_r) = (0usize, 0usize, Vec::with_capacity(active_rules.len()));
    let (mut kt, mut kn): (HashSet<String>, HashSet<String>) = (get_arr(agg, "tasks").into_iter().map(|t| str_f(&t, "id").into()).collect(), get_arr(agg, "notifications").into_iter().map(|n| str_f(&n, "id").into()).collect());
    let (all_tasks, day_k) = (get_arr(agg, "tasks"), &eval_iso[..10.min(eval_iso.len())]);
    for sr in &active_rules {
        for m in evaluate_automation_rule(agg, sr, ev_ms).into_iter().filter(|m| !str_f(m, "sourceId").starts_with("automation-task:")) {
            let (st, sid) = (str_f(&m, "sourceType"), str_f(&m, "sourceId"));
            let sh = auto_hash(&serde_json::to_string(&m).unwrap_or_default());
            let occ = if str_f(sr, "trigger") == "manual" { eval_iso.to_string() } else if matches!(str_f(sr, "trigger"), "due-soon" | "due-passed" | "capacity-exceeded") { format!("{day_k}:{sh}") } else { sh };
            for (ai, act) in arr_slice(sr, "actions").iter().enumerate() {
                let afp = auto_hash(&json!({ "trigger": sr["trigger"], "conditions": sr["conditions"], "failurePolicy": sr["failurePolicy"], "action": act }).to_string());
                match str_f(act, "type") {
                    "notify" => {
                        let v = str_vec(act, "assignmentIds");
                        let tgts: Vec<Option<String>> = if v.is_empty() { vec![None] } else { v.into_iter().map(Some).collect() };
                        for aid in tgts { if kn.insert(format!("automation-notification:{}", auto_hash(&json!([sr["id"], ai, afp, st, sid, aid, occ]).to_string()))) { exp_n += 1; } }
                    }
                    "create-task" => { if kt.insert(format!("automation-task:{}", auto_hash(&json!([sr["id"], ai, afp, st, sid, occ]).to_string()))) { exp_t += 1; } }
                    _ => {
                        let v = find_by_id(&all_tasks, sid).map(|t| str_vec(t, "assignmentIds")).unwrap_or_default();
                        let tgts: Vec<Option<String>> = if v.is_empty() { vec![None] } else { v.into_iter().map(Some).collect() };
                        for aid in tgts { if kn.insert(format!("automation-notification:{}", auto_hash(&json!([sr["id"], ai, afp, st, sid, aid, occ]).to_string()))) { exp_n += 1; } }
                    }
                }
            }
        }
        let mut er = (*sr).clone();
        if let Some(o) = er.as_object_mut() { o.insert("revision".into(), json!(i64_f(sr, "revision").unwrap_or(0) + 1)); o.insert("lastEvaluatedAt".into(), json!(eval_iso)); o.insert("updatedAt".into(), json!(eval_iso)); }
        exp_r.push(er);
    }
    if rules != exp_r.as_slice() || tasks.len() != exp_t || notifs.len() != exp_n { return Err(conflict_msg("automation_preview_changed")); }
    assert_batch_preconditions(agg, tasks, &[])?;
    if !duplicate_ids(notifs).is_empty() { return Err(ApiError::bad_request("자동화 실행 결과에 중복 식별자가 있어요.")); }
    let mut cur_t = all_tasks;
    for t in tasks { assert_project_identity(agg, t)?; upsert_by_id_in_place(&mut cur_t, t.clone()); }
    let cyc = detect_task_dependency_cycles(&cur_t);
    if !cyc.is_empty() { return Err(bad_req_extra("자동화 업무 의존성에 순환이 있어요.", "cycles", json!(cyc))); }
    let mut next = agg.clone();
    set_arr(&mut next, "tasks", cur_t);
    let mut cur_notifs = get_arr(&next, "notifications");
    for n in notifs { fail_issues("자동화 알림을 저장할 수 없어요.", validate_ops_record(&next, "notification", n, srv_ms))?; upsert_by_id_in_place(&mut cur_notifs, n.clone()); }
    set_arr(&mut next, "notifications", cur_notifs);
    let mut cur_rules = get_arr(&next, "automationRules");
    for r in rules { fail_issues("자동화 실행 상태를 저장할 수 없어요.", validate_ops_record(&next, "automation-rule", r, srv_ms))?; upsert_by_id_in_place(&mut cur_rules, r.clone()); }
    set_arr(&mut next, "automationRules", cur_rules);
    Ok(CommandResult::with_derived(next, json!({ "taskCount": tasks.len(), "notificationCount": notifs.len(), "evaluatedRuleCount": rules.len() })))
}

fn apply_schedule_scenario(agg: &Value, cmd: &Value, at: &str) -> Result<CommandResult, ApiError> {
    if !bool_f(&production_schedule_readiness(agg), "complete") { return Err(ApiError::bad_request("schedule_inputs_incomplete")); }
    let bl = cmd.get("baseline").filter(|v| v.is_object()).ok_or_else(|| ApiError::bad_request("baseline이 필요해요."))?;
    let c_tasks = arr_slice(cmd, "tasks");
    let now_ms = parse_iso8601_ms(at).unwrap_or(0);
    let mut iss = validate_ops_record(agg, "schedule-baseline", bl, now_ms);
    let mut cur_t = get_arr(agg, "tasks");
    for t in c_tasks {
        assert_project_identity(agg, t)?;
        if find_by_id(&cur_t, str_f(t, "id")).is_none() { iss.push(format!("schedule-task-missing:{}", str_f(t, "id"))); continue; }
        upsert_by_id_in_place(&mut cur_t, t.clone());
    }
    if !detect_task_dependency_cycles(&cur_t).is_empty() { iss.push("schedule-task-cycle".into()); }
    fail_issues("일정 회복안을 적용할 수 없어요.", iss)?;
    let mut bls = get_arr(agg, "scheduleBaselines");
    if bool_f(bl, "active") { for b in &mut bls { if let Some(o) = b.as_object_mut() { o.insert("active".into(), json!(false)); } } }
    let mut next = agg.clone();
    set_arr(&mut next, "tasks", cur_t);
    set_arr(&mut next, "scheduleBaselines", upsert_by_id(&bls, bl.clone()));
    let sch = derive_critical_path_schedule(&next, now_ms);
    Ok(CommandResult::with_derived(next, json!({ "schedule": sch })))
}

fn apply_set_board_order(agg: &Value, cmd: &Value) -> Result<CommandResult, ApiError> {
    let cols = cmd.get("columns").and_then(Value::as_object).ok_or_else(|| ApiError::bad_request("columns 객체가 필요해요."))?;
    if cols.len() > 128 { return Err(ApiError::bad_request("보드 열이 너무 많아요.")); }
    let tids: HashSet<String> = get_arr(agg, "tasks").into_iter().map(|t| str_f(&t, "id").into()).collect();
    let (mut seen, mut out) = (HashSet::new(), Map::new());
    for (cid_raw, val) in cols {
        let cid = cid_raw.trim();
        let ids = val.as_array().ok_or_else(|| ApiError::bad_request("보드 열 값은 배열이어야 해요."))?;
        if cid.is_empty() || cid.chars().count() > 40 || ids.len() > 500 { return Err(ApiError::bad_request("보드 열 형식이 올바르지 않아요.")); }
        let mut kept = Vec::new();
        for item in ids {
            let id = item.as_str().map(str::trim).unwrap_or("");
            if id.is_empty() || id.chars().count() > 200 { return Err(ApiError::bad_request("보드 작업 식별자 형식이 올바르지 않아요.")); }
            if tids.contains(id) && seen.insert(id.to_string()) { kept.push(json!(id)); }
        }
        if !kept.is_empty() { out.insert(cid.into(), Value::Array(kept)); }
    }
    let mut next = agg.clone();
    if let Some(o) = next.as_object_mut() { o.insert("boardOrder".into(), json!({ "columns": out })); }
    Ok(CommandResult::agg(next))
}

fn apply_set_project_cover(agg: &Value, cmd: &Value) -> Result<CommandResult, ApiError> {
    let stored = match cmd.get("coverImageUrl").ok_or_else(|| ApiError::bad_request("coverImageUrl 필드가 필요해요."))? {
        Value::Null => Value::Null,
        Value::String(s) if is_valid_cover_url(s) => json!(s.trim()),
        _ => return Err(ApiError::bad_request("표지 이미지는 https URL 또는 data:image URL이어야 해요.")),
    };
    let mut next = agg.clone();
    if let Some(o) = next.as_object_mut() { o.insert("coverImageUrl".into(), stored); }
    Ok(CommandResult::agg(next))
}

fn apply_rebaseline_task(agg: &Value, cmd: &Value, at: &str) -> Result<CommandResult, ApiError> {
    let tasks = get_arr(agg, "tasks");
    let task = find_by_id(&tasks, str_f(cmd, "taskId")).ok_or_else(|| ApiError::bad_request("재기준화할 작업을 찾을 수 없어요."))?;
    let new_due = opt_str(cmd, "newDueAt").filter(|s| is_valid_iso(s)).ok_or_else(|| ApiError::bad_request("newDueAt 형식이 올바르지 않아요."))?;
    let reason = str_f(cmd, "reason").trim();
    if reason.is_empty() { return Err(ApiError::bad_request("재기준화 사유가 필요해요.")); }
    let cr_id = opt_str(cmd, "sourceChangeRequestId");
    if opt_str(task, "sourceAgreementMilestoneId").is_some() && cr_id.is_none() { return Err(ApiError::bad_request("계약 마일스톤 작업의 재기준화에는 승인된 변경 요청이 필요해요.")); }
    if let Some(id) = cr_id {
        if !find_by_id(&get_arr(agg, "changeRequests"), id).is_some_and(|r| matches!(str_f(r, "status"), "approved" | "implementing" | "verification" | "completed")) {
            return Err(ApiError::bad_request("승인된 변경 요청을 찾을 수 없어요."));
        }
    }
    let prev = task.get("baselineDueAt").filter(|v| !v.is_null()).or_else(|| task.get("dueAt")).cloned().unwrap_or(Value::Null);
    let mut nt = task.clone();
    if let Some(o) = nt.as_object_mut() { o.insert("baselineDueAt".into(), json!(new_due)); o.insert("dueAt".into(), json!(new_due)); o.insert("statusChangedAt".into(), json!(at)); }
    Ok(CommandResult::with_derived(upsert_field(agg, "tasks", nt), json!({ "previousBaselineDueAt": prev, "nextBaselineDueAt": new_due, "reason": reason })))
}

// --- 상업 계약 (8종) ---
fn check_money(amt: Option<i64>, cur: &str) -> Vec<String> {
    let mut iss = Vec::new();
    if !amt.is_some_and(|a| a >= 0) { iss.push("money-amount-invalid".into()); }
    if !is_valid_currency(cur) { iss.push("money-currency-invalid".into()); }
    iss
}

fn apply_commercial_record(agg: &Value, rec: &Value, actor_user_id: &str) -> Result<Value, ApiError> {
    let (kind, v) = (str_f(rec, "kind"), rec.get("value").ok_or_else(|| ApiError::bad_request("상업 레코드 값이 필요해요."))?);
    assert_project_identity(agg, v)?;
    let ap = actor_party_id(agg, actor_user_id).ok_or_else(|| ApiError::forbidden("프로젝트 당사자만 상업 기록을 작성할 수 있어요."))?;
    let act_a: HashSet<String> = get_arr(agg, "assignments").into_iter().filter(|a| str_f(a, "status") == "active").map(|a| str_f(&a, "id").into()).collect();
    let st = str_f(v, "status");
    match kind {
        "proposal" => {
            if matches!(st, "draft" | "submitted" | "clarification" | "withdrawn") && str_f(v, "proposerPartyId") != ap { return Err(ApiError::forbidden("제안 당사자만 제안서를 작성·제출·철회할 수 있어요.")); }
            let pkgs = get_arr(agg, "scopePackages");
            let sp = pkgs.iter().find(|p| str_f(p, "id") == str_f(v, "scopePackageId") && i64_f(p, "revision") == i64_f(v, "scopePackageRevision"));
            let mut iss = check_money(i64_f(v, "totalAmountMinor"), str_f(v, "currency"));
            match sp {
                None => iss.push("proposal-scope-package-missing".into()),
                Some(p) => {
                    if str_f(p, "status") != "published" { iss.push("proposal-scope-package-not-published".into()); }
                    if i64_f(v, "includedRevisionRounds").unwrap_or(0) < i64_f(p, "includedRevisionRounds").unwrap_or(0) { iss.push("proposal-revision-rounds-below-scope".into()); }
                }
            }
            if str_f(v, "understanding").trim().is_empty() { iss.push("proposal-understanding-missing".into()); }
            if str_f(v, "approach").trim().is_empty() { iss.push("proposal-approach-missing".into()); }
            let ms_tot: i64 = v.get("milestoneDrafts").and_then(Value::as_array).map(|a| a.iter().filter_map(|m| i64_f(m, "amountMinor")).sum()).unwrap_or(0);
            if Some(ms_tot) != i64_f(v, "totalAmountMinor") { iss.push("proposal-milestone-total-mismatch".into()); }
            if st == "submitted" && opt_str(v, "submittedAt").is_none() { iss.push("proposal-submitted-at-missing".into()); }
            fail_issues("제안서를 저장할 수 없어요.", iss)?;
            Ok(upsert_field(agg, "proposals", v.clone()))
        }
        "agreement" => {
            let (pkgs, props, agrs, parties) = (get_arr(agg, "scopePackages"), get_arr(agg, "proposals"), get_arr(agg, "agreements"), get_arr(agg, "parties"));
            let mut iss = check_money(i64_f(v, "totalAmountMinor"), str_f(v, "currency"));
            if !pkgs.iter().any(|p| str_f(p, "id") == str_f(v, "scopePackageId") && i64_f(p, "revision") == i64_f(v, "scopePackageRevision")) { iss.push("agreement-scope-package-missing".into()); }
            if let Some(pid) = opt_str(v, "selectedProposalId") {
                match find_by_id(&props, pid) {
                    None => iss.push("agreement-proposal-missing".into()),
                    Some(p) => {
                        if i64_f(p, "totalAmountMinor") != i64_f(v, "totalAmountMinor") || str_f(p, "currency") != str_f(v, "currency") { iss.push("agreement-proposal-money-mismatch".into()); }
                        if str_f(p, "status") != "selected" { iss.push("agreement-proposal-not-selected".into()); }
                    }
                }
            }
            let pids = str_vec(v, "partyIds");
            if pids.len() < 2 || pids.iter().collect::<HashSet<_>>().len() != pids.len() { iss.push("agreement-parties-invalid".into()); }
            if pids.iter().any(|id| !parties.iter().any(|p| str_f(p, "id") == id)) { iss.push("agreement-party-missing".into()); }
            if matches!(st, "signed" | "active" | "completed") && str_vec(v, "signedEvidenceRefs").is_empty() { iss.push("agreement-signature-evidence-missing".into()); }
            if matches!(st, "active" | "completed") && opt_str(v, "effectiveAt").is_none() { iss.push("agreement-effective-at-missing".into()); }
            if let Some(c) = find_by_id(&agrs, str_f(v, "id")) {
                if i64_f(v, "revision") != i64_f(c, "revision").map(|r| r + 1) { iss.push("agreement-revision-not-sequential".into()); }
                let cs = str_f(c, "status");
                let ok = match cs { "draft" => matches!(st, "party-review" | "signed" | "superseded"), "party-review" => matches!(st, "draft" | "signed" | "superseded"), "signed" => matches!(st, "active" | "terminated" | "superseded"), "active" => matches!(st, "paused" | "completed" | "terminated" | "superseded"), "paused" => matches!(st, "active" | "terminated" | "superseded"), _ => false };
                if cs != st && !ok { iss.push(format!("illegal-agreement-transition:{cs}:{st}")); }
            }
            fail_issues("계약 기록을 저장할 수 없어요.", iss)?;
            Ok(upsert_field(agg, "agreements", v.clone()))
        }
        "change-order" => {
            let agrs = get_arr(agg, "agreements");
            let agr = find_by_id(&agrs, str_f(v, "agreementId"));
            let mut iss = Vec::new();
            if agr.is_none() { iss.push("change-order-agreement-missing".into()); }
            if !get_arr(agg, "changeRequests").iter().any(|r| str_f(r, "id") == str_f(v, "sourceChangeRequestId")) { iss.push("change-order-request-missing".into()); }
            if !get_arr(agg, "scopePackageAddenda").iter().any(|a| str_f(a, "id") == str_f(v, "scopePackageAddendumId")) { iss.push("change-order-addendum-missing".into()); }
            if !is_valid_currency(str_f(v, "currency")) || agr.is_some_and(|a| str_f(a, "currency") != str_f(v, "currency")) { iss.push("change-order-currency-mismatch".into()); }
            let apps = str_vec(v, "approvedByAssignmentIds");
            if matches!(st, "approved" | "implemented") && apps.is_empty() { iss.push("change-order-approval-missing".into()); }
            if apps.iter().any(|id| !act_a.contains(id)) { iss.push("change-order-approver-inactive".into()); }
            fail_issues("ChangeOrder를 저장할 수 없어요.", iss)?;
            Ok(upsert_field(agg, "changeOrders", v.clone()))
        }
        "milestone" => {
            let agrs = get_arr(agg, "agreements");
            let agr = find_by_id(&agrs, str_f(v, "agreementId")).ok_or_else(|| ApiError::bad_request("마일스톤의 계약을 찾을 수 없어요."))?;
            let ms = upsert_by_id(&get_arr(agg, "contractMilestones"), v.clone());
            let rel: Vec<&Value> = ms.iter().filter(|m| str_f(m, "agreementId") == str_f(agr, "id")).collect();
            let mut iss = Vec::new();
            if rel.iter().filter_map(|m| i64_f(m, "sequence")).collect::<HashSet<_>>().len() != rel.len() { iss.push("milestone-sequence-duplicate".into()); }
            let tot: i64 = rel.iter().filter_map(|m| i64_f(m, "amountMinor")).sum();
            if tot > i64_f(agr, "totalAmountMinor").unwrap_or(0) { iss.push("milestone-total-exceeds-agreement".into()); }
            if rel.iter().any(|m| str_f(m, "currency") != str_f(agr, "currency")) { iss.push("milestone-currency-mismatch".into()); }
            if st == "accepted" && str_vec(v, "acceptedSubmissionIds").is_empty() { iss.push("milestone-accepted-submission-missing".into()); }
            let subs = get_arr(agg, "submissions");
            if str_vec(v, "acceptedSubmissionIds").iter().any(|sid| !find_by_id(&subs, sid).is_some_and(|s| str_f(s, "status") == "approved")) { iss.push("milestone-approved-submission-missing".into()); }
            fail_issues("계약 마일스톤을 저장할 수 없어요.", iss)?;
            let mut n = agg.clone(); set_arr(&mut n, "contractMilestones", ms); Ok(n)
        }
        "delivery-revision" => {
            assert_assignment_can_act(agg, actor_user_id, str_f(v, "submittedByAssignmentId"))?;
            let (ms_l, subs, dels) = (get_arr(agg, "contractMilestones"), get_arr(agg, "submissions"), get_arr(agg, "deliveryRevisions"));
            let mut iss = Vec::new();
            if !find_by_id(&ms_l, str_f(v, "milestoneId")).is_some_and(|m| str_f(m, "agreementId") == str_f(v, "agreementId")) { iss.push("delivery-milestone-missing".into()); }
            if !act_a.contains(str_f(v, "submittedByAssignmentId")) { iss.push("delivery-submitter-inactive".into()); }
            let sids = str_vec(v, "submissionIds");
            if sids.is_empty() || sids.iter().any(|sid| find_by_id(&subs, sid).is_none()) { iss.push("delivery-submission-missing".into()); }
            if !is_valid_digest(str_f(v, "checksum")) { iss.push("delivery-checksum-invalid".into()); }
            if matches!(st, "submitted" | "accepted") && opt_str(v, "submittedAt").is_none() { iss.push("delivery-submitted-at-missing".into()); }
            if st == "accepted" && (opt_str(v, "acceptedAt").is_none() || str_vec(v, "licenseEvidenceRefs").is_empty()) { iss.push("delivery-acceptance-incomplete".into()); }
            if let Some(c) = find_by_id(&dels, str_f(v, "id")) {
                if i64_f(v, "revision") != i64_f(c, "revision").map(|r| r + 1) { iss.push("delivery-revision-not-sequential".into()); }
                if str_f(c, "status") == "accepted" && st != "superseded" { iss.push("accepted-delivery-requires-supersession".into()); }
            }
            fail_issues("납품 revision을 저장할 수 없어요.", iss)?;
            Ok(upsert_field(agg, "deliveryRevisions", v.clone()))
        }
        "invoice" => {
            if matches!(st, "draft" | "issued") && str_f(v, "issuerPartyId") != ap { return Err(ApiError::forbidden("청구 발행 당사자만 청구서를 작성·발행할 수 있어요.")); }
            let agrs = get_arr(agg, "agreements");
            let agr = find_by_id(&agrs, str_f(v, "agreementId"));
            let mut iss = check_money(i64_f(v, "amountMinor"), str_f(v, "currency"));
            if agr.is_none() { iss.push("invoice-agreement-missing".into()); } else if agr.is_some_and(|a| str_f(a, "currency") != str_f(v, "currency")) { iss.push("invoice-currency-mismatch".into()); }
            if opt_str(v, "milestoneId").is_some_and(|mid| find_by_id(&get_arr(agg, "contractMilestones"), mid).is_none()) { iss.push("invoice-milestone-missing".into()); }
            if matches!(st, "issued" | "verified" | "disputed" | "settled") && opt_str(v, "issuedAt").is_none() { iss.push("invoice-issued-at-missing".into()); }
            if st == "settled" && opt_str(v, "externalInvoiceRef").is_none() { iss.push("settled-invoice-external-reference-missing".into()); }
            fail_issues("청구 기록을 저장할 수 없어요.", iss)?;
            Ok(upsert_field(agg, "invoices", v.clone()))
        }
        "payment" => {
            let invs = get_arr(agg, "invoices");
            let mut iss = check_money(i64_f(v, "amountMinor"), str_f(v, "currency"));
            match find_by_id(&invs, str_f(v, "invoiceId")).filter(|i| str_f(i, "agreementId") == str_f(v, "agreementId")) {
                None => iss.push("payment-invoice-missing".into()),
                Some(i) => {
                    if i64_f(i, "amountMinor") != i64_f(v, "amountMinor") || str_f(i, "currency") != str_f(v, "currency") { iss.push("payment-invoice-money-mismatch".into()); }
                    if str_f(v, "payerPartyId") != str_f(i, "recipientPartyId") || str_f(v, "payeePartyId") != str_f(i, "issuerPartyId") { iss.push("payment-parties-mismatch".into()); }
                }
            }
            if st == "verified-paid" {
                if opt_str(v, "provider").is_none() || opt_str(v, "externalPaymentRef").is_none() || str_vec(v, "evidenceRefs").is_empty() || opt_str(v, "paidAt").is_none() { iss.push("verified-payment-evidence-incomplete".into()); }
                if !opt_str(v, "verifiedByAssignmentId").is_some_and(|id| act_a.contains(id)) { iss.push("payment-verifier-invalid".into()); }
            }
            if st == "recorded-pending-verification" && opt_str(v, "verifiedByAssignmentId").is_some() { iss.push("pending-payment-cannot-have-verifier".into()); }
            fail_issues("지급 기록을 저장할 수 없어요.", iss)?;
            Ok(upsert_field(agg, "paymentRecords", v.clone()))
        }
        "dispute" => {
            if matches!(st, "open" | "response") && str_f(v, "openedByPartyId") != ap { return Err(ApiError::forbidden("분쟁 제기 당사자만 이 진술을 기록할 수 있어요.")); }
            let (mut iss, resps, parties) = (Vec::new(), str_vec(v, "respondentPartyIds"), get_arr(agg, "parties"));
            if find_by_id(&get_arr(agg, "agreements"), str_f(v, "agreementId")).is_none() { iss.push("dispute-agreement-missing".into()); }
            if str_f(v, "statement").trim().is_empty() { iss.push("dispute-statement-missing".into()); }
            if resps.is_empty() || resps.iter().any(|id| id == str_f(v, "openedByPartyId")) || resps.iter().any(|id| !parties.iter().any(|p| str_f(p, "id") == id)) { iss.push("dispute-respondent-invalid".into()); }
            if matches!(st, "resolved" | "closed") && (opt_str(v, "resolution").is_none() || opt_str(v, "resolvedAt").is_none()) { iss.push("dispute-resolution-incomplete".into()); }
            fail_issues("분쟁 기록을 저장할 수 없어요.", iss)?;
            Ok(upsert_field(agg, "disputes", v.clone()))
        }
        _ => Err(ApiError::bad_request("지원하지 않는 상업 레코드 종류예요.")),
    }
}

// --- 거버넌스 · 범위 패키지 · 크레딧/권리/보상 · 리스크 ---
fn apply_change_request(agg: &Value, cmd: &Value) -> Result<CommandResult, ApiError> {
    let req = cmd.get("request").filter(|v| v.is_object()).ok_or_else(|| ApiError::bad_request("request가 필요해요."))?;
    assert_project_identity(agg, req)?;
    let (hints, stage) = (cmd.get("impactHints").cloned().unwrap_or_else(crate::http_types::json_empty_object), str_f(req, "stage"));
    let (mut acts, mut procs, mut expl) = (Vec::new(), Vec::new(), Vec::new());
    let (mut sev, mut sch, mut comp, mut agr, mut rights) = ("medium", false, false, false, false);
    if stage == "pre-lock" { acts.push("acknowledge"); sev = "low"; expl.push("잠금 전 변경이므로 영향받는 초안 branch를 다시 확인하면 돼요."); }
    else { acts.extend(["rebase", "re-review"]); expl.push("승인된 입력 revision 이후 변경이므로 기준 revision을 다시 고정해야 해요."); }
    if bool_f(&hints, "touchesDialogue") || bool_f(&hints, "touchesCanon") { procs.extend(["story", "storyboard", "lettering", "localization"]); acts.push("revise"); }
    if bool_f(&hints, "touchesVisualAsset") || req.get("changedScopes").and_then(Value::as_array).is_some_and(|a| a.iter().any(|s| matches!(str_f(s, "kind"), "cut" | "layer-group"))) { procs.extend(["storyboard", "line-art", "color", "background"]); acts.push("revise"); }
    if matches!(stage, "post-thumbnail-lock" | "in-final-art" | "post-joint-proof" | "post-publish") { sch = true; comp = true; sev = if stage == "post-thumbnail-lock" { "high" } else { "critical" }; expl.push("ThumbnailLock 이후 변경은 재작업과 일정 재산정이 필요해요."); }
    if bool_f(&hints, "agreementScoped") { agr = true; acts.push("change-order"); expl.push("계약 범위를 벗어나 ChangeOrder 검토가 필요해요."); }
    if bool_f(&hints, "touchesRightsMetadata") { rights = true; acts.push("rights-review"); procs.push("rights-compliance"); }
    if stage == "post-publish" { acts.push("publication-hotfix"); procs.push("distribution"); expl.push("게시본 수정은 별도 hotfix 및 회수 이력이 필요해요."); }
    fn dedup_strs(v: Vec<&str>) -> Vec<&str> { let mut s = HashSet::new(); v.into_iter().filter(|x| s.insert(*x)).collect() }
    let impact = json!({ "severity": sev, "actions": dedup_strs(acts), "affectedProcessKeys": dedup_strs(procs), "invalidatedApprovalIds": str_vec(&hints, "affectedApprovalIds"), "requiresScheduleRebaseline": sch, "requiresCompensationReview": comp, "requiresAgreementChange": agr, "requiresRightsReview": rights, "explanation": expl });
    Ok(CommandResult::with_derived(upsert_field(agg, "changeRequests", req.clone()), json!({ "impact": impact })))
}

fn build_scope_pkg(raw: &Value) -> Result<Value, ApiError> {
    let (scopes, inputs) = (arr_slice(raw, "scopes"), arr_slice(raw, "inputRevisionRefs"));
    if scopes.is_empty() || str_vec(raw, "deliverableSpecifications").is_empty() || str_vec(raw, "acceptanceCriteria").is_empty() { return Err(ApiError::bad_request("Scope package requires scopes, specifications, and acceptance criteria.")); }
    if str_f(raw, "status") == "published" && inputs.is_empty() { return Err(ApiError::bad_request("Published scope package requires pinned input revisions.")); }
    let mut di = raw.clone();
    if let Some(o) = di.as_object_mut() { o.remove("digest"); o.insert("scopes".into(), json!(scopes.iter().map(scope_key).collect::<Vec<_>>())); o.insert("inputRevisionRefs".into(), json!(inputs.iter().map(|r| str_f(r, "digest")).collect::<Vec<_>>())); }
    let mut pkg = raw.clone();
    if let Some(o) = pkg.as_object_mut() { o.insert("digest".into(), json!(stable_production_fingerprint(&di))); }
    Ok(pkg)
}

fn apply_publish_scope_package(agg: &Value, cmd: &Value) -> Result<CommandResult, ApiError> {
    let raw = cmd.get("scopePackage").filter(|v| v.is_object()).ok_or_else(|| ApiError::bad_request("scopePackage가 필요해요."))?;
    assert_project_identity(agg, raw)?;
    let mut pkgs = get_arr(agg, "scopePackages");
    if find_by_id(&pkgs, str_f(raw, "id")).is_some() { return Err(ApiError::bad_request("기존 발주 범위는 Addendum 명령으로만 변경할 수 있어요.")); }
    let pkg = build_scope_pkg(raw)?;
    let dig = str_f(&pkg, "digest").to_string();
    pkgs.push(pkg);
    let mut next = agg.clone(); set_arr(&mut next, "scopePackages", pkgs);
    Ok(CommandResult::with_derived(next, json!({ "digest": dig })))
}

fn apply_amend_scope_package(agg: &Value, cmd: &Value) -> Result<CommandResult, ApiError> {
    let pkgs = get_arr(agg, "scopePackages");
    let prev = find_by_id(&pkgs, str_f(cmd, "previousPackageId")).ok_or_else(|| ApiError::bad_request("변경할 발주 범위를 찾을 수 없어요."))?.clone();
    let repl_raw = cmd.get("replacement").filter(|v| v.is_object()).ok_or_else(|| ApiError::bad_request("replacement가 필요해요."))?;
    assert_project_identity(agg, repl_raw)?;
    let repl = build_scope_pkg(repl_raw)?;
    let reason = str_f(cmd, "reason").trim();
    if str_f(&prev, "id") != str_f(&repl, "id") || i64_f(&repl, "revision") != i64_f(&prev, "revision").map(|r| r + 1) || reason.is_empty() {
        return Err(ApiError::bad_request("Scope package addendum requires same id, next revision, and reason."));
    }
    let changed: Vec<String> = repl.as_object().map(|o| o.iter().filter(|(k, v)| prev.get(*k) != Some(*v)).map(|(k, _)| k.clone()).collect()).unwrap_or_default();
    let addenda = get_arr(agg, "scopePackageAddenda");
    let seq = addenda.iter().filter(|a| str_f(a, "scopePackageId") == str_f(&prev, "id")).count() + 1;
    let addendum = json!({ "id": str_f(cmd, "addendumId"), "scopePackageId": str_f(&prev, "id"), "sequence": seq, "reason": reason, "changedFields": changed, "replacementScopePackageRevision": repl["revision"], "createdAt": cmd["createdAt"] });
    let mut arch = get_arr(agg, "scopePackageRevisionArchive"); arch.push(prev);
    let dig = str_f(&repl, "digest").to_string();
    let mut next = agg.clone();
    set_arr(&mut next, "scopePackages", upsert_by_id(&pkgs, repl));
    set_arr(&mut next, "scopePackageRevisionArchive", arch);
    set_arr(&mut next, "scopePackageAddenda", upsert_by_id(&addenda, addendum.clone()));
    Ok(CommandResult::with_derived(next, json!({ "addendum": addendum, "digest": dig })))
}

fn apply_upsert_contribution(agg: &Value, cmd: &Value, actor_user_id: &str) -> Result<CommandResult, ApiError> {
    let c = cmd.get("contribution").filter(|v| v.is_object()).ok_or_else(|| ApiError::bad_request("contribution이 필요해요."))?;
    assert_project_identity(agg, c)?;
    assert_assignment_can_act(agg, actor_user_id, str_f(c, "assignmentId"))?;
    Ok(CommandResult::agg(upsert_field(agg, "contributions", c.clone())))
}

fn apply_credit_manifest(agg: &Value, cmd: &Value) -> Result<CommandResult, ApiError> {
    let m = cmd.get("manifest").filter(|v| v.is_object()).ok_or_else(|| ApiError::bad_request("manifest가 필요해요."))?;
    assert_project_identity(agg, m)?;
    let revs = arr_slice(m, "contentRevisionRefs");
    let pf = preflight_credit_manifest(Some(m), revs, &get_arr(agg, "contributions"), &get_arr(agg, "rightsInterests"), &str_vec(cmd, "requiredApproverAssignmentIds"));
    if str_f(m, "status") == "approved" && !bool_f(&pf, "passed") { return Err(bad_req_extra("크레딧 승인 조건이 충족되지 않았어요.", "preflight", pf)); }
    Ok(CommandResult::with_derived(upsert_field(agg, "creditManifests", m.clone()), json!({ "preflight": pf })))
}

fn apply_rights_interest(agg: &Value, cmd: &Value) -> Result<CommandResult, ApiError> {
    let i = cmd.get("interest").filter(|v| v.is_object()).ok_or_else(|| ApiError::bad_request("interest가 필요해요."))?;
    assert_project_identity(agg, i)?;
    Ok(CommandResult::agg(upsert_field(agg, "rightsInterests", i.clone())))
}

fn apply_compensation_plan(agg: &Value, cmd: &Value) -> Result<CommandResult, ApiError> {
    let plan = cmd.get("plan").filter(|v| v.is_object()).ok_or_else(|| ApiError::bad_request("plan이 필요해요."))?;
    assert_project_identity(agg, plan)?;
    let mut iss = Vec::new();
    for r in arr_slice(plan, "revenueShareRules") {
        let rid = str_f(r, "id");
        let Some(map) = r.get("partySharesBasisPoints").and_then(Value::as_object).filter(|m| !m.is_empty()) else { iss.push(format!("empty-revenue-share:{rid}")); continue; };
        let (mut tot, mut bad) = (0_i64, false);
        for val in map.values() { match val.as_i64() { Some(n) if (0..=10_000).contains(&n) => tot += n, _ => bad = true } }
        if bad { iss.push(format!("invalid-revenue-share:{rid}")); }
        if tot > 10_000 { iss.push(format!("revenue-share-over-100-percent:{rid}")); }
        if str_f(r, "basis") == "net" && str_vec(r, "deductions").is_empty() { iss.push(format!("net-revenue-deductions-missing:{rid}")); }
    }
    if matches!(str_f(plan, "status"), "agreed" | "active") && opt_str(plan, "agreementRevisionRef").is_none() { iss.push("active-compensation-plan-without-agreement".into()); }
    fail_issues("보상·수익 배분 계획이 올바르지 않아요.", iss)?;
    Ok(CommandResult::agg(upsert_field(agg, "compensationPlans", plan.clone())))
}

fn apply_upsert_risk(agg: &Value, cmd: &Value) -> Result<CommandResult, ApiError> {
    let r = cmd.get("risk").filter(|v| v.is_object()).ok_or_else(|| ApiError::bad_request("risk가 필요해요."))?;
    assert_project_identity(agg, r)?;
    let risks = get_arr(agg, "risks");
    let (cur, rev) = (find_by_id(&risks, str_f(r, "id")), i64_f(r, "revision").unwrap_or(0));
    if (cur.is_none() && rev != 1) || cur.is_some_and(|c| rev != i64_f(c, "revision").unwrap_or(0) + 1) { return Err(conflict_msg("위험 항목 revision이 현재 값과 일치하지 않아요.")); }
    if opt_str(r, "ownerAssignmentId").is_some_and(|oid| !get_arr(agg, "assignments").iter().any(|a| str_f(a, "id") == oid && str_f(a, "status") == "active")) { return Err(ApiError::bad_request("위험 담당자는 활성 역할 배정이어야 해요.")); }
    fail_issues("위험 항목을 저장할 수 없어요.", validate_production_risk(r))?;
    Ok(CommandResult::agg(upsert_field(agg, "risks", r.clone())))
}

fn apply_transition_risk(agg: &Value, cmd: &Value, at: &str) -> Result<CommandResult, ApiError> {
    let risks = get_arr(agg, "risks");
    let r = find_by_id(&risks, str_f(cmd, "riskId")).ok_or_else(|| ApiError::bad_request("변경할 위험 항목을 찾을 수 없어요."))?;
    if i64_f(r, "revision") != i64_f(cmd, "expectedRiskRevision") { return Err(conflict_msg("위험 항목이 다른 사용자에 의해 변경됐어요.")); }
    let (from, to, rsn) = (str_f(r, "status"), str_f(cmd, "toStatus"), str_f(cmd, "reason").trim());
    let ok = from == to || match from {
        "open" | "monitoring" => matches!(to, "monitoring" | "mitigating" | "occurred" | "accepted" | "dismissed" | "resolved") && (from != "monitoring" || to != "monitoring"),
        "mitigating" => matches!(to, "monitoring" | "occurred" | "accepted" | "resolved"),
        "occurred" => matches!(to, "mitigating" | "accepted" | "resolved"),
        "accepted" => matches!(to, "occurred" | "resolved" | "closed"),
        "resolved" => matches!(to, "open" | "monitoring" | "closed"),
        "dismissed" => matches!(to, "open" | "closed"),
        "closed" => to == "open",
        _ => false,
    };
    if !ok { return Err(ApiError::bad_request(&format!("Illegal production risk transition: {from} -> {to}"))); }
    if matches!(to, "accepted" | "dismissed" | "resolved" | "closed") && rsn.is_empty() { return Err(ApiError::bad_request(&format!("Production risk transition to {to} requires a reason."))); }
    let mut nr = r.clone();
    if let Some(o) = nr.as_object_mut() {
        o.insert("revision".into(), json!(i64_f(r, "revision").unwrap_or(0) + 1)); o.insert("status".into(), json!(to));
        if to == "accepted" { o.insert("acceptedReason".into(), json!(rsn)); }
        if to == "dismissed" { o.insert("dismissedReason".into(), json!(rsn)); }
        if matches!(to, "resolved" | "closed") { o.insert("resolutionSummary".into(), json!(rsn)); }
        if to == "occurred" && o.get("occurredAt").is_none_or(Value::is_null) { o.insert("occurredAt".into(), json!(at)); }
        if to == "resolved" { o.insert("resolvedAt".into(), json!(at)); } else if to == "open" { o.insert("resolvedAt".into(), Value::Null); o.insert("closedAt".into(), Value::Null); }
        if to == "closed" { o.insert("closedAt".into(), json!(at)); }
        o.insert("updatedAt".into(), json!(at)); o.insert("lastEvaluatedAt".into(), json!(at));
    }
    Ok(CommandResult::agg(upsert_field(agg, "risks", nr)))
}

fn apply_upsert_risk_response(agg: &Value, cmd: &Value) -> Result<CommandResult, ApiError> {
    let resp = cmd.get("response").filter(|v| v.is_object()).ok_or_else(|| ApiError::bad_request("response가 필요해요."))?;
    assert_project_identity(agg, resp)?;
    let (resps, risks) = (get_arr(agg, "riskResponses"), get_arr(agg, "risks"));
    let cur = find_by_id(&resps, str_f(resp, "id"));
    if find_by_id(&risks, str_f(resp, "riskId")).is_none() { return Err(ApiError::bad_request("대응을 연결할 위험 항목을 찾을 수 없어요.")); }
    if cur.is_some_and(|c| str_f(c, "riskId") != str_f(resp, "riskId")) { return Err(ApiError::bad_request("위험 대응의 연결 대상은 변경할 수 없어요.")); }
    if (cur.is_none() && str_f(resp, "status") != "proposed") || cur.is_some_and(|c| str_f(c, "status") != str_f(resp, "status")) { return Err(ApiError::bad_request("위험 대응 상태 변경은 전용 상태 전이 명령을 사용해야 해요.")); }
    if opt_str(resp, "ownerAssignmentId").is_some_and(|oid| !get_arr(agg, "assignments").iter().any(|a| str_f(a, "id") == oid && str_f(a, "status") == "active")) { return Err(ApiError::bad_request("위험 대응 담당자는 활성 역할 배정이어야 해요.")); }
    if opt_str(resp, "linkedTaskId").is_some_and(|tid| find_by_id(&get_arr(agg, "tasks"), tid).is_none()) { return Err(ApiError::bad_request("위험 대응에 연결할 작업을 찾을 수 없어요.")); }
    Ok(CommandResult::agg(upsert_field(agg, "riskResponses", resp.clone())))
}

fn apply_transition_risk_response(agg: &Value, cmd: &Value, at: &str) -> Result<CommandResult, ApiError> {
    let resps = get_arr(agg, "riskResponses");
    let r = find_by_id(&resps, str_f(cmd, "responseId")).ok_or_else(|| ApiError::bad_request("상태를 변경할 위험 대응을 찾을 수 없어요."))?;
    let cur_rev = i64_f(r, "revision").unwrap_or(0);
    if i64_f(cmd, "expectedResponseRevision").is_some_and(|e| e != cur_rev) { return Err(conflict_msg("위험 대응 revision이 현재 값과 일치하지 않아요.")); }
    let (from, to) = (str_f(r, "status"), str_f(cmd, "toStatus"));
    if from == to { return Ok(CommandResult::agg(agg.clone())); }
    let ok = match from { "proposed" => matches!(to, "approved" | "cancelled"), "approved" => matches!(to, "in-progress" | "cancelled"), "in-progress" => matches!(to, "completed" | "cancelled"), "cancelled" => to == "proposed", _ => false };
    if !ok { return Err(ApiError::bad_request(&format!("Illegal production risk response transition: {from} -> {to}"))); }
    let (eff, rsn) = (opt_str(cmd, "actualEffect").map(str::trim).filter(|s| !s.is_empty()), opt_str(cmd, "reason").map(str::trim).filter(|s| !s.is_empty()));
    if to == "completed" && eff.is_none() { return Err(ApiError::bad_request("Completed production risk response requires an actual effect.")); }
    if to == "cancelled" && rsn.is_none() { return Err(ApiError::bad_request("Cancelled production risk response requires a reason.")); }
    let mut nr = r.clone();
    if let Some(o) = nr.as_object_mut() {
        o.insert("revision".into(), json!(cur_rev + 1)); o.insert("status".into(), json!(to)); o.insert("updatedAt".into(), json!(at));
        if to == "completed" { o.insert("actualEffect".into(), json!(eff)); o.insert("completedAt".into(), json!(at)); }
        if to == "cancelled" { o.insert("cancellationReason".into(), json!(rsn)); o.insert("cancelledAt".into(), json!(at)); }
        if to == "approved" && o.get("approvedAt").is_none_or(Value::is_null) { o.insert("approvedAt".into(), json!(at)); }
        if to == "in-progress" && o.get("startedAt").is_none_or(Value::is_null) { o.insert("startedAt".into(), json!(at)); }
        if to == "proposed" { for k in ["actualEffect", "cancellationReason", "approvedAt", "startedAt", "completedAt", "cancelledAt"] { o.insert(k.into(), Value::Null); } }
    }
    Ok(CommandResult::agg(upsert_field(agg, "riskResponses", nr)))
}

fn apply_suppress_risk_signal(agg: &Value, cmd: &Value, actor_user_id: &str, at: &str) -> Result<CommandResult, ApiError> {
    let sigs = get_arr(agg, "riskSignals");
    let sig = find_by_id(&sigs, str_f(cmd, "signalId")).ok_or_else(|| ApiError::bad_request("숨길 위험 신호를 찾을 수 없어요."))?;
    if str_f(sig, "severity") == "critical" { return Err(ApiError::bad_request("긴급 위험 신호는 숨길 수 없어요.")); }
    let asgn = str_f(cmd, "suppressedByAssignmentId");
    assert_assignment_can_act(agg, actor_user_id, asgn)?;
    let mut ns = sig.clone();
    if let Some(o) = ns.as_object_mut() {
        o.insert("state".into(), json!("suppressed"));
        o.insert("suppression".into(), json!({ "reason": str_f(cmd, "reason"), "suppressedByAssignmentId": asgn, "suppressedAt": at, "expiresAt": cmd.get("expiresAt").cloned().unwrap_or(Value::Null) }));
    }
    Ok(CommandResult::agg(upsert_field(agg, "riskSignals", ns)))
}

fn apply_update_risk_policy(agg: &Value, cmd: &Value) -> Result<CommandResult, ApiError> {
    let pol = cmd.get("policy").filter(|v| v.is_object()).ok_or_else(|| ApiError::bad_request("policy가 필요해요."))?;
    assert_project_identity(agg, pol)?;
    if i64_f(pol, "revision") != Some(agg.pointer("/riskPolicy/revision").and_then(Value::as_i64).unwrap_or(0) + 1) { return Err(conflict_msg("위험 정책 revision이 현재 값과 일치하지 않아요.")); }
    if i64_f(pol, "blockedWarningHours").unwrap_or(0) > i64_f(pol, "blockedCriticalHours").unwrap_or(0) { return Err(ApiError::bad_request("차단 경고 기준은 긴급 기준보다 클 수 없어요.")); }
    if f64_f(pol, "capacityWarningPercent").unwrap_or(0.0) > f64_f(pol, "capacityCriticalPercent").unwrap_or(0.0) { return Err(ApiError::bad_request("작업량 주의 기준은 긴급 기준보다 클 수 없어요.")); }
    let mut next = agg.clone();
    if let Some(o) = next.as_object_mut() { o.insert("riskPolicy".into(), pol.clone()); }
    Ok(CommandResult::agg(next))
}
