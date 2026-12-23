#![forbid(unsafe_code)]
//! 기획(9종)·스냅샷(7종)·협업 그래프·회차·인수인계 도메인 커맨드 구현.

use std::collections::HashSet;
use serde_json::{json, Value};

use super::commands_workflow_review::evaluate_review_approval;
use super::ledger::stable_production_fingerprint;
use super::project_aggregate::{
    active_actor_assignment_ids, active_assignments, assert_assignment_can_act,
    assert_project_identity, bad_req_extra, bool_f, f64_f, fail_issues, find_by_id, get_arr,
    i64_f, is_valid_currency, is_valid_revision_ref, opt_str, scope_contains, scope_depth, set_arr,
    str_f, str_vec, upsert_by_id, validate_scope_ref, CommandResult, DECISION_DOMAINS,
    REVIEW_LANES,
};
use crate::crypto::parse_iso8601_ms;
use crate::security_middleware::ApiError;

pub fn handle_planning_collab_command(
    agg: &Value,
    cmd: &Value,
    actor_user_id: &str,
) -> Result<Option<CommandResult>, ApiError> {
    match str_f(cmd, "type") {
        "upsert-planning-record" => {
            let rec = cmd.get("record").ok_or_else(|| ApiError::bad_request("기획 레코드가 필요해요."))?;
            Ok(Some(CommandResult::agg(apply_planning_record(agg, rec, actor_user_id)?)))
        }
        "create-planning-snapshot" => {
            let snap = cmd.get("snapshot").ok_or_else(|| ApiError::bad_request("기획 snapshot 입력이 필요해요."))?;
            Ok(Some(apply_planning_snapshot(agg, snap, actor_user_id)?))
        }
        "configure-collaboration" => Ok(Some(apply_configure_collaboration(agg, cmd, actor_user_id)?)),
        "upsert-clarification" => {
            let c = cmd.get("clarification").ok_or_else(|| ApiError::bad_request("clarification이 필요해요."))?;
            Ok(Some(apply_upsert_clarification(agg, c, actor_user_id)?))
        }
        "upsert-branch" => {
            let b = cmd.get("branch").ok_or_else(|| ApiError::bad_request("branch가 필요해요."))?;
            Ok(Some(apply_upsert_branch(agg, b, actor_user_id)?))
        }
        "upsert-merge-request" => {
            let mr = cmd.get("mergeRequest").ok_or_else(|| ApiError::bad_request("mergeRequest가 필요해요."))?;
            Ok(Some(apply_upsert_merge_request(agg, mr, actor_user_id)?))
        }
        "upsert-episode" => {
            let ep = cmd.get("episode").ok_or_else(|| ApiError::bad_request("episode가 필요해요."))?;
            Ok(Some(CommandResult::agg(apply_episode_command(agg, ep)?)))
        }
        "upsert-handoff" => {
            let h = cmd.get("handoff").ok_or_else(|| ApiError::bad_request("handoff가 필요해요."))?;
            Ok(Some(apply_handoff_command(agg, h)?))
        }
        _ => Ok(None),
    }
}

pub fn validate_production_risk(risk: &Value) -> Vec<String> {
    let mut issues = Vec::new();
    if str_f(risk, "title").trim().is_empty() { issues.push("risk-title-missing".into()); }
    if str_f(risk, "description").trim().is_empty() { issues.push("risk-description-missing".into()); }
    if i64_f(risk, "revision").unwrap_or(0) < 1 { issues.push("risk-revision-invalid".into()); }
    let (p, i, e) = (i64_f(risk, "probability").unwrap_or(0), i64_f(risk, "impact").unwrap_or(0), i64_f(risk, "exposureScore").unwrap_or(-1));
    if !(1..=5).contains(&p) || !(1..=5).contains(&i) || e != p * i { issues.push("risk-exposure-mismatch".into()); }
    if !f64_f(risk, "priorityScore").is_some_and(|v| (0.0..=100.0).contains(&v)) { issues.push("risk-priority-invalid".into()); }
    let st = str_f(risk, "status");
    if str_f(risk, "mitigation").trim().is_empty() && matches!(st, "open" | "monitoring" | "mitigating" | "occurred") {
        issues.push("risk-mitigation-missing".into());
    }
    if st == "accepted" && str_f(risk, "acceptedReason").trim().is_empty() { issues.push("accepted-risk-reason-missing".into()); }
    if st == "dismissed" && str_f(risk, "dismissedReason").trim().is_empty() { issues.push("dismissed-risk-reason-missing".into()); }
    if matches!(st, "resolved" | "closed") && str_f(risk, "resolutionSummary").trim().is_empty() { issues.push("resolved-risk-summary-missing".into()); }
    if str_f(risk, "source") == "automatic" && str_vec(risk, "signalIds").is_empty() { issues.push("automatic-risk-signal-missing".into()); }
    issues
}

pub fn preflight_credit_manifest(
    manifest: Option<&Value>,
    content_revs: &[Value],
    contributions: &[Value],
    rights: &[Value],
    required_approvers: &[String],
) -> Value {
    let Some(m) = manifest else {
        return json!({ "passed": false, "blockers": ["승인된 크레딧 manifest가 없어요."], "warnings": [] });
    };
    let (mut blockers, mut warnings) = (Vec::new(), Vec::new());
    if str_f(m, "status") != "approved" { blockers.push("크레딧 manifest가 승인 상태가 아니에요.".into()); }
    let rev_set = |list: &[Value]| -> HashSet<String> {
        list.iter().map(|r| format!("{}:{}:{}", str_f(r, "lineage"), str_f(r, "id"), str_f(r, "digest"))).collect()
    };
    let m_revs = m.get("contentRevisionRefs").and_then(Value::as_array).map(Vec::as_slice).unwrap_or(&[]);
    if rev_set(m_revs) != rev_set(content_revs) { blockers.push("크레딧 manifest가 게시 후보 revision과 일치하지 않아요.".into()); }
    let app_by: HashSet<String> = str_vec(m, "approvedByAssignmentIds").into_iter().collect();
    for req in required_approvers {
        if !app_by.contains(req) { blockers.push(format!("필수 크레딧 승인자 {req}의 승인이 없어요.")); }
    }
    let entries = m.get("entries").and_then(Value::as_array).map(Vec::as_slice).unwrap_or(&[]);
    let entry_parties: HashSet<&str> = entries.iter().map(|e| str_f(e, "partyId")).collect();
    for c in contributions {
        if c.get("approvedAt").is_none_or(Value::is_null) { continue; }
        let (cid, pid) = (str_f(c, "id"), str_f(c, "partyId"));
        if !entry_parties.contains(pid) { warnings.push(format!("승인된 기여 {cid}의 당사자가 공개 크레딧에 없어요.")); }
        let cs = c.get("scope").unwrap_or(&Value::Null);
        let covered = entries.iter().any(|e| str_f(e, "partyId") == pid && e.get("scopes").and_then(Value::as_array).is_some_and(|s| s.iter().any(|x| scope_contains(x, cs))));
        if !covered { warnings.push(format!("기여 {cid}의 범위를 포함하는 크레딧 항목이 없어요.")); }
    }
    let disputed = rights.iter().filter(|r| str_f(r, "status") == "disputed").count();
    if disputed > 0 { blockers.push(format!("분쟁 중인 권리 항목 {disputed}개가 있어요.")); }
    let expired = rights.iter().filter(|r| str_f(r, "status") == "expired").count();
    if expired > 0 { blockers.push(format!("만료된 권리 항목 {expired}개가 있어요.")); }
    json!({ "passed": blockers.is_empty(), "blockers": blockers, "warnings": warnings })
}

fn validate_planning_revision(cur: Option<&Value>, next: &Value) -> Vec<String> {
    let mut issues = Vec::new();
    let nr = i64_f(next, "revision").unwrap_or(0);
    if nr < 1 { issues.push("planning-revision-invalid".into()); }
    if let Some(c) = cur {
        if str_f(c, "id") != str_f(next, "id") || str_f(c, "projectId") != str_f(next, "projectId") { issues.push("planning-identity-changed".into()); }
        let (cs, ns) = (str_f(c, "status"), str_f(next, "status"));
        if matches!(cs, "superseded" | "archived") { issues.push("planning-terminal-document-mutated".into()); }
        if nr != i64_f(c, "revision").unwrap_or(0) + 1 { issues.push("planning-revision-not-sequential".into()); }
        if matches!(cs, "approved" | "locked") && ns != "superseded" { issues.push("approved-planning-document-requires-supersession".into()); }
    }
    if matches!(str_f(next, "status"), "approved" | "locked") && str_vec(next, "approvedByAssignmentIds").is_empty() {
        issues.push("planning-approval-missing".into());
    }
    issues
}

fn assert_approved_planning_evidence(agg: &Value, val: &Value) -> Result<(), ApiError> {
    let Some(approvers) = val.get("approvedByAssignmentIds").and_then(Value::as_array) else { return Ok(()) };
    if !matches!(str_f(val, "status"), "approved" | "locked") { return Ok(()); }
    let active_ids: HashSet<String> = get_arr(agg, "assignments").into_iter().filter(|a| str_f(a, "status") == "active").map(|a| str_f(&a, "id").into()).collect();
    let doc_id = str_f(val, "id");
    let approved_ids: HashSet<String> = get_arr(agg, "reviewDecisions").into_iter()
        .filter(|d| str_f(d, "reviewRoundId") == doc_id && matches!(str_f(d, "value"), "approve" | "approve-with-conditions"))
        .map(|d| str_f(&d, "assignmentId").into()).collect();
    let inactive: Vec<&str> = approvers.iter().filter_map(Value::as_str).filter(|id| !active_ids.contains(*id)).collect();
    let missing: Vec<&str> = approvers.iter().filter_map(Value::as_str).filter(|id| !approved_ids.contains(*id)).collect();
    if !inactive.is_empty() || !missing.is_empty() {
        return Err(ApiError::new(400, json!({
            "statusCode": 400, "error": "Bad Request", "message": "승인된 기획 문서의 역할·검수 증빙이 부족해요.",
            "inactiveAssignmentIds": inactive, "missingApprovalEvidenceAssignmentIds": missing,
        })));
    }
    Ok(())
}

fn can_decide_authority(agg: &Value, asgn_id: &str, domain: &str, scope: &Value, at: &str) -> bool {
    let Some(at_ms) = parse_iso8601_ms(at) else { return false };
    let asgns = get_arr(agg, "assignments");
    if !active_assignments(&asgns, at_ms).iter().any(|a| str_f(a, "id") == asgn_id && a.get("scope").is_some_and(|s| scope_contains(s, scope))) {
        return false;
    }
    let rules = get_arr(agg, "authorityRules");
    let mut matched: Vec<&Value> = rules.iter().filter(|r| {
        str_f(r, "domain") == domain && r.get("scope").is_some_and(|s| scope_contains(s, scope))
            && parse_iso8601_ms(str_f(r, "effectiveFrom")).is_some_and(|s| at_ms >= s)
            && opt_str(r, "expiresAt").is_none_or(|e| parse_iso8601_ms(e).is_some_and(|em| at_ms <= em))
    }).collect();
    matched.sort_by_key(|a| std::cmp::Reverse(scope_depth(a.get("scope").unwrap_or(&Value::Null))));
    matched.first().is_some_and(|r| opt_str(r, "decisionAssignmentId") == Some(asgn_id) || opt_str(r, "mediatorAssignmentId") == Some(asgn_id))
}

pub fn apply_planning_record(agg: &Value, record: &Value, actor_user_id: &str) -> Result<Value, ApiError> {
    let kind = str_f(record, "kind");
    let val = record.get("value").ok_or_else(|| ApiError::bad_request("기획 레코드 값이 필요해요."))?;
    assert_project_identity(agg, val)?;
    assert_approved_planning_evidence(agg, val)?;
    let (id, st) = (str_f(val, "id"), str_f(val, "status"));
    let locked = matches!(st, "approved" | "locked");
    let mut next = agg.clone();
    match kind {
        "project-brief" => {
            let list = get_arr(agg, "projectBriefs");
            let mut iss = validate_planning_revision(find_by_id(&list, id), val);
            if str_f(val, "title").trim().is_empty() { iss.push("brief-title-missing".into()); }
            if str_f(val, "logline").trim().is_empty() { iss.push("brief-logline-missing".into()); }
            if locked {
                if str_f(val, "synopsis").trim().is_empty() { iss.push("brief-synopsis-missing".into()); }
                if str_vec(val, "audience").is_empty() { iss.push("brief-audience-missing".into()); }
                if str_vec(val, "platformProfileRefs").is_empty() { iss.push("brief-platform-missing".into()); }
            }
            fail_issues("Project Brief를 저장할 수 없어요.", iss)?;
            set_arr(&mut next, "projectBriefs", upsert_by_id(&list, val.clone()));
        }
        "series-master" => {
            let list = get_arr(agg, "seriesMasters");
            let mut iss = validate_planning_revision(find_by_id(&list, id), val);
            if str_f(val, "premise").trim().is_empty() { iss.push("series-premise-missing".into()); }
            if locked {
                if str_vec(val, "worldRules").is_empty() { iss.push("series-world-rules-missing".into()); }
                if str_vec(val, "styleRules").is_empty() { iss.push("series-style-rules-missing".into()); }
            }
            fail_issues("Series Master를 저장할 수 없어요.", iss)?;
            set_arr(&mut next, "seriesMasters", upsert_by_id(&list, val.clone()));
        }
        "season-plan" => {
            let list = get_arr(agg, "seasonPlans");
            let mut iss = validate_planning_revision(find_by_id(&list, id), val);
            if str_f(val, "title").trim().is_empty() { iss.push("season-title-missing".into()); }
            if str_f(val, "goal").trim().is_empty() { iss.push("season-goal-missing".into()); }
            let target = i64_f(val, "targetEpisodeCount").unwrap_or(0);
            if target < 1 { iss.push("season-episode-count-invalid".into()); }
            if str_vec(val, "episodeOrder").len() as i64 > target { iss.push("season-order-exceeds-target".into()); }
            if i64_f(val, "releaseCadenceDays").is_some_and(|c| c < 1) { iss.push("season-cadence-invalid".into()); }
            let (cap, cur) = (i64_f(val, "budgetCapMinor"), opt_str(val, "currency"));
            if cap.is_some_and(|c| c < 0) { iss.push("season-budget-invalid".into()); }
            if cap.is_none() != cur.is_none() || cur.is_some_and(|c| !is_valid_currency(c)) { iss.push("season-budget-currency-incomplete".into()); }
            fail_issues("시즌 계획을 저장할 수 없어요.", iss)?;
            set_arr(&mut next, "seasonPlans", upsert_by_id(&list, val.clone()));
        }
        "episode-plan" => {
            let list = get_arr(agg, "episodePlans");
            let mut iss = validate_planning_revision(find_by_id(&list, id), val);
            if i64_f(val, "episodeNumber").unwrap_or(-1) < 0 { iss.push("episode-number-invalid".into()); }
            if str_f(val, "title").trim().is_empty() { iss.push("episode-title-missing".into()); }
            if str_f(val, "logline").trim().is_empty() { iss.push("episode-logline-missing".into()); }
            if i64_f(val, "targetCutCount").unwrap_or(0) < 1 { iss.push("episode-cut-count-invalid".into()); }
            if i64_f(val, "targetScrollHeightPx").unwrap_or(0) < 1 { iss.push("episode-scroll-height-invalid".into()); }
            if locked {
                if str_f(val, "openingHook").trim().is_empty() { iss.push("episode-hook-missing".into()); }
                if str_f(val, "coreConflict").trim().is_empty() { iss.push("episode-conflict-missing".into()); }
                if str_f(val, "cliffhanger").trim().is_empty() { iss.push("episode-cliffhanger-missing".into()); }
                if val.get("narrativeRevisionRef").is_none_or(Value::is_null) { iss.push("episode-narrative-revision-missing".into()); }
            }
            fail_issues("회차 계획을 저장할 수 없어요.", iss)?;
            set_arr(&mut next, "episodePlans", upsert_by_id(&list, val.clone()));
        }
        "scene-plan" => {
            let list = get_arr(agg, "scenePlans");
            let mut iss = validate_planning_revision(find_by_id(&list, id), val);
            if !get_arr(agg, "episodePlans").iter().any(|e| str_f(e, "episodeId") == str_f(val, "episodeId")) {
                iss.push("scene-episode-plan-missing".into());
            }
            if i64_f(val, "order").unwrap_or(-1) < 0 { iss.push("scene-order-invalid".into()); }
            if str_f(val, "purpose").trim().is_empty() { iss.push("scene-purpose-missing".into()); }
            if str_f(val, "emotionalBeat").trim().is_empty() { iss.push("scene-emotional-beat-missing".into()); }
            if f64_f(val, "estimatedMinutes").unwrap_or(-1.0) < 0.0 { iss.push("scene-estimate-invalid".into()); }
            fail_issues("장면 계획을 저장할 수 없어요.", iss)?;
            set_arr(&mut next, "scenePlans", upsert_by_id(&list, val.clone()));
        }
        "cut-plan" => {
            let list = get_arr(agg, "cutPlans");
            let mut iss = validate_planning_revision(find_by_id(&list, id), val);
            if !get_arr(agg, "scenePlans").iter().any(|s| str_f(s, "sceneId") == str_f(val, "sceneId") && str_f(s, "episodeId") == str_f(val, "episodeId")) {
                iss.push("cut-scene-plan-missing".into());
            }
            if i64_f(val, "order").unwrap_or(-1) < 0 { iss.push("cut-order-invalid".into()); }
            if str_f(val, "framing").trim().is_empty() { iss.push("cut-framing-missing".into()); }
            if str_f(val, "camera").trim().is_empty() { iss.push("cut-camera-missing".into()); }
            if f64_f(val, "estimatedHours").unwrap_or(-1.0) < 0.0 { iss.push("cut-estimate-invalid".into()); }
            fail_issues("컷 계획을 저장할 수 없어요.", iss)?;
            set_arr(&mut next, "cutPlans", upsert_by_id(&list, val.clone()));
        }
        "asset-requirement" => {
            let mut iss = Vec::new();
            if str_f(val, "title").trim().is_empty() { iss.push("asset-requirement-title-missing".into()); }
            if str_f(val, "specification").trim().is_empty() { iss.push("asset-requirement-specification-missing".into()); }
            if str_vec(val, "sourcePlanRefs").is_empty() { iss.push("asset-requirement-source-missing".into()); }
            if str_f(val, "sourcing") != "internal" && str_vec(val, "rightsRequirements").is_empty() { iss.push("asset-requirement-rights-missing".into()); }
            fail_issues("소재 요구사항을 저장할 수 없어요.", iss)?;
            let list = get_arr(agg, "assetRequirements");
            set_arr(&mut next, "assetRequirements", upsert_by_id(&list, val.clone()));
        }
        "risk" => {
            if let Some(oid) = opt_str(val, "ownerAssignmentId") {
                if !get_arr(agg, "assignments").iter().any(|a| str_f(a, "id") == oid && str_f(a, "status") == "active") {
                    return Err(ApiError::bad_request("위험 담당자는 활성 역할 배정이어야 해요."));
                }
            }
            fail_issues("위험 항목을 저장할 수 없어요.", validate_production_risk(val))?;
            let list = get_arr(agg, "risks");
            set_arr(&mut next, "risks", upsert_by_id(&list, val.clone()));
        }
        "decision" => {
            let decider = str_f(val, "decidedByAssignmentId");
            assert_assignment_can_act(agg, actor_user_id, decider)?;
            let domain = str_f(val, "domain");
            if !DECISION_DOMAINS.contains(&domain) { return Err(ApiError::bad_request("지원하지 않는 결정 도메인이에요.")); }
            let scope = val.get("scope").ok_or_else(|| ApiError::bad_request("decision scope가 필요해요."))?;
            validate_scope_ref(scope)?;
            let mut iss = Vec::new();
            if str_f(val, "question").trim().is_empty() { iss.push("decision-question-missing".into()); }
            if str_f(val, "decision").trim().is_empty() { iss.push("decision-value-missing".into()); }
            if str_f(val, "rationale").trim().is_empty() { iss.push("decision-rationale-missing".into()); }
            if !can_decide_authority(agg, decider, domain, scope, str_f(val, "createdAt")) { iss.push("decision-maker-not-authorized".into()); }
            if str_vec(val, "consultedAssignmentIds").iter().any(|c| c == decider) { iss.push("decision-maker-listed-as-consulted".into()); }
            if let Some(sup) = opt_str(val, "supersedesDecisionId") {
                let decs = get_arr(agg, "decisions");
                if !find_by_id(&decs, sup).is_some_and(|d| str_f(d, "domain") == domain) {
                    iss.push("superseded-decision-missing-or-domain-mismatch".into());
                }
            }
            fail_issues("결정 기록을 저장할 수 없어요.", iss)?;
            let list = get_arr(agg, "decisions");
            set_arr(&mut next, "decisions", upsert_by_id(&list, val.clone()));
        }
        _ => return Err(ApiError::bad_request("지원하지 않는 기획 레코드 종류예요.")),
    }
    Ok(next)
}

fn apply_planning_snapshot(agg: &Value, input: &Value, actor_user_id: &str) -> Result<CommandResult, ApiError> {
    assert_project_identity(agg, input)?;
    let id = str_f(input, "id");
    let mut snaps = get_arr(agg, "planningSnapshots");
    if find_by_id(&snaps, id).is_some() { return Err(ApiError::bad_request("같은 기획 snapshot 식별자가 이미 있어요.")); }
    let scope = input.get("scope").ok_or_else(|| ApiError::bad_request("snapshot scope가 필요해요."))?;
    validate_scope_ref(scope)?;
    let (approvers, doc_refs) = (str_vec(input, "approvedByAssignmentIds"), str_vec(input, "documentRefs"));
    let src_revs = input.get("sourceRevisionRefs").and_then(Value::as_array).cloned().unwrap_or_default();
    if src_revs.is_empty() || doc_refs.is_empty() || approvers.is_empty() {
        return Err(ApiError::bad_request("기획 snapshot에는 원본 revision, 문서, 승인자가 필요해요."));
    }
    let active_ids: HashSet<String> = get_arr(agg, "assignments").into_iter().filter(|a| str_f(a, "status") == "active").map(|a| str_f(&a, "id").into()).collect();
    if approvers.iter().any(|a| !active_ids.contains(a)) { return Err(ApiError::bad_request("기획 snapshot 승인자는 모두 활성 역할 배정이어야 해요.")); }
    if !active_actor_assignment_ids(agg, actor_user_id).iter().any(|a| approvers.contains(a)) {
        return Err(ApiError::forbidden("snapshot 승인자 중 한 명만 snapshot을 확정할 수 있어요."));
    }
    let approved_asgns: HashSet<String> = get_arr(agg, "reviewDecisions").into_iter()
        .filter(|d| str_f(d, "reviewRoundId") == id && matches!(str_f(d, "value"), "approve" | "approve-with-conditions"))
        .map(|d| str_f(&d, "assignmentId").into()).collect();
    let missing: Vec<&String> = approvers.iter().filter(|a| !approved_asgns.contains(*a)).collect();
    if !missing.is_empty() { return Err(bad_req_extra("snapshot 승인 결정 증빙이 부족해요.", "missingApprovalAssignmentIds", json!(missing))); }
    let stype = str_f(input, "type");
    let digest = stable_production_fingerprint(&json!({
        "projectId": input["projectId"], "scope": scope, "type": stype,
        "sourceRevisionRefs": src_revs.iter().map(|r| str_f(r, "digest")).collect::<Vec<_>>(),
        "documentRefs": &doc_refs, "approvedByAssignmentIds": &approvers, "createdAt": input["createdAt"],
    }));
    let mut snapshot = input.clone();
    if let Some(o) = snapshot.as_object_mut() { o.insert("digest".into(), json!(digest)); }
    let mut episodes = get_arr(agg, "episodes");
    if matches!(stype, "story-lock" | "thumbnail-lock" | "joint-proof" | "publication") {
        if str_f(scope, "kind") != "episode" { return Err(ApiError::bad_request("회차 잠금 snapshot은 episode scope여야 해요.")); }
        let ep_id = str_f(scope, "id");
        let mut ep = episodes.iter().find(|e| str_f(e, "episodeId") == ep_id).cloned()
            .ok_or_else(|| ApiError::bad_request("snapshot 대상 회차를 찾을 수 없어요."))?;
        let next_rev = i64_f(&ep, "revision").unwrap_or(0) + 1;
        if let Some(o) = ep.as_object_mut() { o.insert("revision".into(), json!(next_rev)); o.insert("updatedAt".into(), input["createdAt"].clone()); }
        match stype {
            "story-lock" => {
                let r = src_revs.iter().rev().find(|r| str_f(r, "lineage") == "narrative").ok_or_else(|| ApiError::bad_request("StoryLock에는 narrative revision이 필요해요."))?;
                if let Some(o) = ep.as_object_mut() { o.insert("storyLockApproved".into(), json!(true)); o.insert("narrativeRevisionRef".into(), r.clone()); }
            }
            "thumbnail-lock" => {
                let r = src_revs.iter().rev().find(|r| str_f(r, "lineage") == "visual").ok_or_else(|| ApiError::bad_request("ThumbnailLock에는 visual revision이 필요해요."))?;
                if let Some(o) = ep.as_object_mut() { o.insert("thumbnailLockApproved".into(), json!(true)); o.insert("visualRevisionRef".into(), r.clone()); }
            }
            "joint-proof" => {
                let r = src_revs.iter().rev().find(|r| str_f(r, "lineage") == "integrated").ok_or_else(|| ApiError::bad_request("JointProof에는 integrated revision이 필요해요."))?;
                if let Some(o) = ep.as_object_mut() { o.insert("jointProofApproved".into(), json!(true)); o.insert("integratedRevisionRef".into(), r.clone()); }
            }
            _ => {
                if !bool_f(&ep, "jointProofApproved") { return Err(ApiError::bad_request("게시 snapshot 전에 JointProof 승인이 필요해요.")); }
                let manifests = get_arr(agg, "creditManifests");
                let manifest = manifests.iter().filter(|m| opt_str(m, "episodeId") == Some(ep_id)).max_by_key(|m| i64_f(m, "revision").unwrap_or(0));
                let pf = preflight_credit_manifest(manifest, &src_revs, &get_arr(agg, "contributions"), &get_arr(agg, "rightsInterests"), &approvers);
                if !bool_f(&pf, "passed") { return Err(bad_req_extra("게시 snapshot의 크레딧·권리 preflight가 실패했어요.", "preflight", pf)); }
                if let Some(o) = ep.as_object_mut() { o.insert("creditPreflightPassed".into(), json!(true)); o.insert("publicationPreflightPassed".into(), json!(true)); }
            }
        }
        episodes = upsert_by_id(&episodes, ep);
    }
    snaps.push(snapshot.clone());
    let mut next = agg.clone();
    set_arr(&mut next, "episodes", episodes);
    set_arr(&mut next, "planningSnapshots", snaps);
    Ok(CommandResult::with_derived(next, json!({ "snapshot": snapshot })))
}

fn apply_configure_collaboration(agg: &Value, cmd: &Value, actor_user_id: &str) -> Result<CommandResult, ApiError> {
    let parties = cmd.get("parties").and_then(Value::as_array).cloned().ok_or_else(|| ApiError::bad_request("parties 배열이 필요해요."))?;
    let asgns = cmd.get("assignments").and_then(Value::as_array).cloned().ok_or_else(|| ApiError::bad_request("assignments 배열이 필요해요."))?;
    let rules = cmd.get("authorityRules").and_then(Value::as_array).cloned().unwrap_or_default();
    if parties.is_empty() || asgns.is_empty() { return Err(ApiError::bad_request("협업 당사자와 역할 배정은 1개 이상이어야 해요.")); }
    let (mut issues, mut pids, mut aids) = (Vec::new(), HashSet::new(), HashSet::new());
    for p in &parties {
        let pid = str_f(p, "id");
        if !pids.insert(pid.to_string()) { issues.push(format!("duplicate-party:{pid}")); }
        if str_f(p, "publicDisplayName").trim().is_empty() { issues.push(format!("missing-public-name:{pid}")); }
    }
    for a in &asgns {
        let aid = str_f(a, "id");
        if !aids.insert(aid.to_string()) { issues.push(format!("duplicate-assignment:{aid}")); }
        if !pids.contains(str_f(a, "partyId")) { issues.push(format!("unknown-assignment-party:{aid}")); }
        if let (Some(s), Some(e)) = (parse_iso8601_ms(str_f(a, "startsAt")), opt_str(a, "endsAt").and_then(parse_iso8601_ms)) {
            if e < s { issues.push(format!("invalid-assignment-range:{aid}")); }
        }
    }
    for r in &rules {
        let rid = str_f(r, "id");
        for k in ["proposerAssignmentIds", "requiredConsultAssignmentIds", "requiredApproverAssignmentIds", "vetoAssignmentIds"] {
            for id in str_vec(r, k) { if !aids.contains(&id) { issues.push(format!("unknown-authority-assignment:{rid}:{id}")); } }
        }
        for k in ["decisionAssignmentId", "mediatorAssignmentId"] {
            if let Some(id) = opt_str(r, k) { if !aids.contains(id) { issues.push(format!("unknown-authority-assignment:{rid}:{id}")); } }
        }
        if let Some(q) = r.get("quorum").and_then(Value::as_object) {
            let (app, elig) = (q.get("approvals").and_then(Value::as_i64).unwrap_or(0), q.get("eligible").and_then(Value::as_i64).unwrap_or(0));
            if app < 1 || elig < app || elig != str_vec(r, "requiredApproverAssignmentIds").len() as i64 {
                issues.push(format!("invalid-authority-quorum:{rid}"));
            }
        }
    }
    fail_issues("협업 역할·권한 그래프가 올바르지 않아요.", issues)?;
    for op in get_arr(agg, "parties").into_iter().filter(|p| opt_str(p, "accountUserId") == Some(actor_user_id)) {
        let pid = str_f(&op, "id");
        if !parties.iter().any(|p| str_f(p, "id") == pid && opt_str(p, "accountUserId") == Some(actor_user_id)) {
            return Err(ApiError::bad_request("프로젝트 소유 당사자는 협업 설정에서 제거할 수 없어요."));
        }
    }
    let mut charters = get_arr(agg, "charters");
    if let Some(ch) = cmd.get("charter").filter(|v| !v.is_null()) {
        assert_project_identity(agg, ch)?;
        let mut ciss = Vec::new();
        if str_f(ch, "coreExperience").trim().is_empty() { ciss.push("missing-core-experience".into()); }
        if str_vec(ch, "immutablePrinciples").is_empty() { ciss.push("missing-immutable-principles".into()); }
        if str_vec(ch, "feedbackPrinciples").is_empty() { ciss.push("missing-feedback-principles".into()); }
        if str_vec(ch, "communicationRules").is_empty() { ciss.push("missing-communication-rules".into()); }
        if matches!(str_f(ch, "status"), "active" | "agreed") {
            let conf: HashSet<String> = str_vec(ch, "confirmedByAssignmentIds").into_iter().collect();
            for a in &asgns {
                if bool_f(a, "lead") && matches!(str_f(a, "roleType"), "story-lead" | "art-lead" | "producer") && !conf.contains(str_f(a, "id")) {
                    ciss.push(format!("missing-charter-confirmation:{}", str_f(a, "id")));
                }
            }
        }
        fail_issues("Creative Charter가 완료되지 않았어요.", ciss)?;
        charters = upsert_by_id(&charters, ch.clone());
    }
    let mut next = agg.clone();
    set_arr(&mut next, "parties", parties);
    set_arr(&mut next, "assignments", asgns);
    set_arr(&mut next, "authorityRules", rules);
    set_arr(&mut next, "charters", charters);
    Ok(CommandResult::agg(next))
}

fn apply_upsert_clarification(agg: &Value, clar: &Value, actor_user_id: &str) -> Result<CommandResult, ApiError> {
    let hid = str_f(clar, "handoffId");
    if !get_arr(agg, "handoffs").iter().any(|h| str_f(h, "id") == hid) { return Err(ApiError::bad_request("질문이 참조하는 인수인계 패키지가 없어요.")); }
    let list = get_arr(agg, "clarifications");
    let cur = find_by_id(&list, str_f(clar, "id"));
    let st = str_f(clar, "status");
    if matches!(st, "decision-recorded" | "answered") {
        let Some(c) = cur.filter(|c| str_f(c, "handoffId") == hid) else {
            return Err(ApiError::bad_request("답변을 기록할 기존 인계 질문이 없어요."));
        };
        assert_assignment_can_act(agg, actor_user_id, str_f(c, "answerOwnerAssignmentId"))?;
        if str_f(c, "status") == st && c.get("answer") == clar.get("answer") && c.get("decisionRecordId") == clar.get("decisionRecordId") {
            return Ok(CommandResult::agg(agg.clone()));
        }
        if !matches!(str_f(c, "status"), "open" | "answered") { return Err(ApiError::bad_request("이미 결정된 질문은 다시 답변할 수 없어요.")); }
        if opt_str(clar, "answer").is_none_or(|s| s.trim().is_empty()) || (st == "decision-recorded" && opt_str(clar, "decisionRecordId").is_none_or(str::is_empty)) {
            return Err(ApiError::bad_request("답변과 결정 근거를 확인해 주세요."));
        }
        let mut rec = c.clone();
        if let Some(o) = rec.as_object_mut() {
            o.insert("status".into(), json!(st)); o.insert("answer".into(), clar["answer"].clone());
            o.insert("decisionRecordId".into(), clar.get("decisionRecordId").cloned().unwrap_or(Value::Null));
            o.insert("updatedAt".into(), clar["updatedAt"].clone());
        }
        let mut next = agg.clone();
        set_arr(&mut next, "clarifications", upsert_by_id(&list, rec));
        return Ok(CommandResult::agg(next));
    }
    assert_assignment_can_act(agg, actor_user_id, cur.map(|c| str_f(c, "askedByAssignmentId")).unwrap_or_else(|| str_f(clar, "askedByAssignmentId")))?;
    let mut next = agg.clone();
    set_arr(&mut next, "clarifications", upsert_by_id(&list, clar.clone()));
    Ok(CommandResult::agg(next))
}

fn apply_upsert_branch(agg: &Value, br: &Value, actor_user_id: &str) -> Result<CommandResult, ApiError> {
    assert_project_identity(agg, br)?;
    assert_assignment_can_act(agg, actor_user_id, str_f(br, "ownerAssignmentId"))?;
    let list = get_arr(agg, "branches");
    let cur = find_by_id(&list, str_f(br, "id"));
    let mut iss = Vec::new();
    let (ep_id, lin) = (str_f(br, "episodeId"), str_f(br, "lineage"));
    if !get_arr(agg, "episodes").iter().any(|e| str_f(e, "episodeId") == ep_id) { iss.push("branch-episode-missing".into()); }
    if !get_arr(agg, "assignments").iter().any(|a| str_f(a, "id") == str_f(br, "ownerAssignmentId") && str_f(a, "status") == "active") { iss.push("branch-owner-inactive".into()); }
    let (base, head) = (br.get("baseRevisionRef").unwrap_or(&Value::Null), br.get("headRevisionRef").unwrap_or(&Value::Null));
    if !is_valid_revision_ref(base) || !is_valid_revision_ref(head) || str_f(base, "lineage") != lin || str_f(head, "lineage") != lin { iss.push("branch-lineage-mismatch".into()); }
    if i64_f(head, "revision").unwrap_or(0) < i64_f(base, "revision").unwrap_or(0) { iss.push("branch-head-before-base".into()); }
    if br.get("allowedScopes").and_then(Value::as_array).is_none_or(Vec::is_empty) { iss.push("branch-scope-empty".into()); }
    if let Some(c) = cur {
        if str_f(c, "episodeId") != ep_id { iss.push("branch-identity-changed".into()); }
        if str_f(c, "ownerAssignmentId") != str_f(br, "ownerAssignmentId") { iss.push("branch-owner-changed".into()); }
        if str_f(c, "lineage") != lin || str_f(c, "mergeTarget") != str_f(br, "mergeTarget") { iss.push("branch-lineage-changed".into()); }
        let (cs, ns) = (str_f(c, "status"), str_f(br, "status"));
        let ok = match cs { "active" => matches!(ns, "review" | "closed" | "expired"), "review" => matches!(ns, "active" | "merged" | "closed" | "expired"), _ => false };
        if cs != ns && !ok { iss.push(format!("illegal-branch-transition:{cs}:{ns}")); }
        if i64_f(head, "revision").unwrap_or(0) < c.pointer("/headRevisionRef/revision").and_then(Value::as_i64).unwrap_or(0) { iss.push("branch-head-regressed".into()); }
    }
    fail_issues("창작 branch를 저장할 수 없어요.", iss)?;
    let mut next = agg.clone();
    set_arr(&mut next, "branches", upsert_by_id(&list, br.clone()));
    Ok(CommandResult::agg(next))
}

fn apply_upsert_merge_request(agg: &Value, mr: &Value, actor_user_id: &str) -> Result<CommandResult, ApiError> {
    assert_project_identity(agg, mr)?;
    assert_assignment_can_act(agg, actor_user_id, str_f(mr, "createdByAssignmentId"))?;
    let (branches, mrs) = (get_arr(agg, "branches"), get_arr(agg, "mergeRequests"));
    let Some(br) = find_by_id(&branches, str_f(mr, "sourceBranchId")) else {
        return Err(bad_req_extra("병합 요청을 저장할 수 없어요.", "issues", json!(["merge-source-branch-missing"])));
    };
    let cur = find_by_id(&mrs, str_f(mr, "id"));
    let (tlin, st) = (str_f(mr, "targetLineage"), str_f(mr, "status"));
    let mut iss = Vec::new();
    if str_f(mr, "episodeId") != str_f(br, "episodeId") { iss.push("merge-branch-identity-mismatch".into()); }
    if tlin != str_f(br, "mergeTarget") { iss.push("merge-target-lineage-mismatch".into()); }
    let (prop, head) = (mr.get("proposedRevisionRef").unwrap_or(&Value::Null), br.get("headRevisionRef").unwrap_or(&Value::Null));
    if str_f(prop, "lineage") != str_f(br, "lineage") { iss.push("merge-proposed-lineage-mismatch".into()); }
    if str_f(prop, "id") != str_f(head, "id") || str_f(prop, "digest") != str_f(head, "digest") { iss.push("merge-proposed-head-mismatch".into()); }
    if str_f(mr.get("baseRevisionRef").unwrap_or(&Value::Null), "lineage") != tlin { iss.push("merge-base-lineage-mismatch".into()); }
    let merged_ref = mr.get("mergedRevisionRef").filter(|v| !v.is_null());
    if st == "merged" {
        if merged_ref.is_none() { iss.push("merge-result-revision-missing".into()); }
        else if merged_ref.is_some_and(|r| str_f(r, "lineage") != tlin) { iss.push("merge-result-lineage-mismatch".into()); }
    } else if merged_ref.is_some() { iss.push("merge-result-revision-premature".into()); }
    let changed = mr.get("changedScopes").and_then(Value::as_array).cloned().unwrap_or_default();
    let allowed = br.get("allowedScopes").and_then(Value::as_array).cloned().unwrap_or_default();
    if changed.is_empty() { iss.push("merge-changed-scope-empty".into()); }
    for s in &changed {
        if !allowed.iter().any(|a| scope_contains(a, s)) { iss.push(format!("merge-scope-outside-branch:{}:{}", str_f(s, "kind"), str_f(s, "id"))); }
    }
    let lanes = str_vec(mr, "requiredReviewLanes");
    let lset: HashSet<&str> = lanes.iter().map(String::as_str).collect();
    if lset.len() != lanes.len() || lanes.iter().any(|l| !REVIEW_LANES.contains(&l.as_str())) { iss.push("merge-review-lanes-duplicate".into()); }
    if let Some(c) = cur {
        if str_f(c, "episodeId") != str_f(mr, "episodeId") || str_f(c, "sourceBranchId") != str_f(mr, "sourceBranchId") { iss.push("merge-request-identity-changed".into()); }
        let cs = str_f(c, "status");
        let ok = match cs {
            "draft" => matches!(st, "ready-for-review" | "closed"),
            "ready-for-review" => matches!(st, "changes-requested" | "approved" | "conflicted" | "closed"),
            "changes-requested" | "conflicted" => matches!(st, "draft" | "ready-for-review" | "closed"),
            "approved" => matches!(st, "merged" | "conflicted" | "closed"),
            _ => false,
        };
        if cs != st && !ok { iss.push(format!("illegal-merge-transition:{cs}:{st}")); }
    }
    if st == "merged" && !matches!(str_f(br, "status"), "review" | "merged") { iss.push("merge-branch-not-reviewable".into()); }
    fail_issues("병합 요청을 저장할 수 없어요.", iss)?;
    if matches!(st, "approved" | "merged") {
        let pols = get_arr(agg, "reviewPolicies");
        let pol = find_by_id(&pols, str_f(mr, "mergePolicyId")).ok_or_else(|| ApiError::bad_request("병합 승인 정책을 찾을 수 없어요."))?;
        let slanes: Vec<Value> = pol.get("lanes").and_then(Value::as_array).cloned().unwrap_or_default().into_iter().filter(|l| lset.contains(str_f(l, "lane"))).collect();
        if slanes.len() != lset.len() { return Err(ApiError::bad_request("병합 요청의 필수 검수 lane이 정책에 모두 포함되지 않았어요.")); }
        let mut sp = pol.clone();
        if let Some(o) = sp.as_object_mut() { o.insert("lanes".into(), Value::Array(slanes)); }
        let decs: Vec<Value> = get_arr(agg, "reviewDecisions").into_iter().filter(|d| str_f(d, "reviewRoundId") == str_f(mr, "id")).collect();
        let app = evaluate_review_approval(&sp, &decs);
        if !bool_f(&app, "approved") { return Err(bad_req_extra("필수 검수 lane이 승인되지 않았어요.", "approval", app)); }
    }
    let (mut next_brs, mut next_eps) = (branches.clone(), get_arr(agg, "episodes"));
    if st == "merged" {
        let rev = merged_ref.ok_or_else(|| ApiError::bad_request("병합 결과 revision과 source branch가 필요해요."))?;
        let mut ubr = br.clone();
        if let Some(o) = ubr.as_object_mut() { o.insert("status".into(), json!("merged")); }
        next_brs = upsert_by_id(&next_brs, ubr);
        let mut ep = next_eps.iter().find(|e| str_f(e, "episodeId") == str_f(mr, "episodeId")).cloned().ok_or_else(|| ApiError::bad_request("병합 대상 회차를 찾을 수 없어요."))?;
        let field = match tlin { "narrative" => "narrativeRevisionRef", "visual" => "visualRevisionRef", _ => "integratedRevisionRef" };
        let nr = i64_f(&ep, "revision").unwrap_or(0) + 1;
        if let Some(o) = ep.as_object_mut() { o.insert(field.into(), rev.clone()); o.insert("revision".into(), json!(nr)); }
        next_eps = upsert_by_id(&next_eps, ep);
    }
    let mut next = agg.clone();
    set_arr(&mut next, "branches", next_brs);
    set_arr(&mut next, "episodes", next_eps);
    set_arr(&mut next, "mergeRequests", upsert_by_id(&mrs, mr.clone()));
    Ok(CommandResult::agg(next))
}

fn ep_transition_ok(from: &str, to: &str) -> bool {
    match from {
        "episode-planning" => matches!(to, "story-drafting" | "cancelled"),
        "story-drafting" => matches!(to, "story-review" | "blocked" | "paused-health" | "cancelled"),
        "story-review" => matches!(to, "story-drafting" | "story-ready-for-art" | "blocked" | "cancelled"),
        "story-ready-for-art" => matches!(to, "art-clarification" | "thumbnailing" | "change-request-open" | "cancelled"),
        "art-clarification" => matches!(to, "story-ready-for-art" | "thumbnailing" | "blocked" | "change-request-open" | "cancelled"),
        "thumbnailing" => matches!(to, "thumbnail-joint-review" | "blocked" | "paused-health" | "change-request-open" | "cancelled"),
        "thumbnail-joint-review" => matches!(to, "thumbnailing" | "thumbnail-locked" | "blocked" | "change-request-open" | "cancelled"),
        "thumbnail-locked" => matches!(to, "final-art-production" | "change-request-open" | "cancelled"),
        "final-art-production" => matches!(to, "lettering-and-integration" | "blocked" | "paused-health" | "change-request-open" | "creator-replacement" | "cancelled"),
        "lettering-and-integration" => matches!(to, "joint-proof" | "final-art-production" | "blocked" | "change-request-open" | "cancelled"),
        "joint-proof" => matches!(to, "lettering-and-integration" | "publish-ready" | "blocked" | "change-request-open" | "cancelled"),
        "publish-ready" => matches!(to, "published" | "joint-proof" | "change-request-open" | "cancelled"),
        "published" => to == "change-request-open",
        "blocked" => matches!(to, "story-drafting" | "story-review" | "art-clarification" | "thumbnailing" | "final-art-production" | "lettering-and-integration" | "joint-proof" | "cancelled"),
        "paused-health" => matches!(to, "story-drafting" | "thumbnailing" | "final-art-production" | "creator-replacement" | "cancelled"),
        "paused-contract" => matches!(to, "story-drafting" | "thumbnailing" | "final-art-production" | "cancelled"),
        "change-request-open" => matches!(to, "story-review" | "story-ready-for-art" | "thumbnailing" | "thumbnail-joint-review" | "final-art-production" | "lettering-and-integration" | "joint-proof" | "publish-ready" | "published" | "cancelled"),
        "creator-replacement" => matches!(to, "story-drafting" | "thumbnailing" | "final-art-production" | "paused-contract" | "cancelled"),
        _ => false,
    }
}

pub fn apply_episode_command(agg: &Value, ep: &Value) -> Result<Value, ApiError> {
    assert_project_identity(agg, ep)?;
    let list = get_arr(agg, "episodes");
    let target = str_f(ep, "state");
    let next_ep = match find_by_id(&list, str_f(ep, "id")) {
        None => {
            if i64_f(ep, "revision").unwrap_or(-1) != 0 || !matches!(target, "episode-planning" | "story-drafting") {
                return Err(ApiError::bad_request("새 회차 협업은 기획 또는 스토리 초안 상태의 revision 0으로 시작해야 해요."));
            }
            ep.clone()
        }
        Some(cur) => {
            let cs = str_f(cur, "state");
            if cs != target {
                if !ep_transition_ok(cs, target) { return Err(ApiError::bad_request(&format!("Illegal episode collaboration transition: {cs} -> {target}"))); }
                let flag = |k: &str| ep.get(k).and_then(Value::as_bool).or_else(|| cur.get(k).and_then(Value::as_bool)).unwrap_or(false);
                if matches!(target, "story-ready-for-art" | "art-clarification" | "thumbnailing") {
                    if !flag("storyLockApproved") { return Err(ApiError::bad_request("Episode cannot enter art production without StoryLock approval.")); }
                    if opt_str(ep, "activeHandoffId").or_else(|| opt_str(cur, "activeHandoffId")).is_none() {
                        return Err(ApiError::bad_request("Episode cannot enter art production without an active handoff."));
                    }
                }
                if matches!(target, "thumbnail-locked" | "final-art-production" | "lettering-and-integration" | "joint-proof") && !flag("thumbnailLockApproved") {
                    return Err(ApiError::bad_request("Episode cannot continue without ThumbnailLock approval."));
                }
                if target == "publish-ready" && (!flag("jointProofApproved") || !flag("creditPreflightPassed") || !flag("publicationPreflightPassed")) {
                    return Err(ApiError::bad_request("Joint proof and preflight approvals are required."));
                }
                let blk = i64_f(ep, "openBlockerCount").or_else(|| i64_f(cur, "openBlockerCount")).unwrap_or(0);
                if blk > 0 && !matches!(target, "blocked" | "change-request-open" | "cancelled") {
                    return Err(ApiError::bad_request("Open blockers prevent the requested episode transition."));
                }
            }
            let mut m = cur.as_object().cloned().unwrap_or_default();
            if let Some(src) = ep.as_object() { for (k, v) in src { m.insert(k.clone(), v.clone()); } }
            m.insert("revision".into(), json!(i64_f(cur, "revision").unwrap_or(0) + 1));
            Value::Object(m)
        }
    };
    let mut next = agg.clone();
    set_arr(&mut next, "episodes", upsert_by_id(&list, next_ep));
    Ok(next)
}

fn evaluate_handoff_readiness(h: &Value, clars: &[Value]) -> Value {
    let (mut hb, mut adv) = (Vec::new(), Vec::new());
    let mk = |c: &str, m: String, s: &str| json!({ "code": c, "message": m, "scope": null, "severity": s });
    let open_blk = clars.iter().filter(|t| bool_f(t, "blocking") && !matches!(str_f(t, "status"), "decision-recorded" | "accepted-risk" | "closed")).count();
    if h.get("storySnapshotRef").is_none_or(Value::is_null) { hb.push(mk("story-snapshot-missing", "승인된 스토리 스냅샷이 없어요.".into(), "blocker")); }
    if h.get("storyLockRef").is_none_or(Value::is_null) { hb.push(mk("story-lock-missing", "StoryLock이 없어 작화 시작을 승인할 수 없어요.".into(), "blocker")); }
    if open_blk > 0 { hb.push(mk("blocking-clarification-open", format!("차단 질문 {open_blk}개가 열려 있어요."), "blocker")); }
    let (cn, sn, bn, ln) = (str_vec(h, "characterBibleRevisionRefs").len(), str_vec(h, "sceneRefs").len(), str_vec(h, "beatRefs").len(), str_vec(h, "locationReferenceRefs").len());
    if cn == 0 { hb.push(mk("character-reference-missing", "캐릭터 기준 revision이 없어요.".into(), "blocker")); }
    if sn > 0 && ln == 0 { hb.push(mk("location-reference-missing", "장면의 장소 기준 자료가 없어요.".into(), "blocker")); }
    let has_r = opt_str(h, "rightsAndAiPolicyRef").is_some();
    if !has_r { hb.push(mk("rights-ai-policy-missing", "권리·AI 처리 정책이 확정되지 않았어요.".into(), "blocker")); }
    let (ni, ss) = (if opt_str(h, "episodeIntentRef").is_some() { 20 } else { 0 }, if sn > 0 && bn > 0 { 15 } else { 0 });
    let rf = (((if cn > 0 { 0.5_f64 } else { 0.0_f64 }) + (if ln > 0 { 0.5_f64 } else { 0.0_f64 })) * 15.0_f64).round() as i64;
    let dl = if !str_vec(h, "lockedDialogueRefs").is_empty() { 10 } else { 0 };
    let co = if !str_vec(h, "continuityReferenceRefs").is_empty() { 10 } else { 0 };
    let tc = match (opt_str(h, "platformProfileRef").is_some(), opt_str(h, "technicalDeliveryRuleRef").is_some()) { (true, true) => 10, (true, false) => 5, _ => 0 };
    let ro = if opt_str(h, "reviewPolicyRef").is_some() && !str_vec(h, "decisionOwnerAssignmentIds").is_empty() { 10 } else { 0 };
    let rc = match (has_r, opt_str(h, "creditPolicyRef").is_some()) { (true, true) => 10, (true, false) | (false, true) => 5, _ => 0 };
    let score = ni + ss + rf + dl + co + tc + ro + rc;
    if ni == 0 { adv.push(mk("episode-intent-missing", "회차 의도표를 추가하면 시각 해석의 기준이 분명해져요.".into(), "warning")); }
    if h.get("dueAt").is_none_or(Value::is_null) { adv.push(mk("due-date-missing", "인수인계 기한이 없어요.".into(), "warning")); }
    if score < 70 { adv.push(mk("readiness-score-low", format!("인수인계 준비도 점수가 {score}점이에요."), "warning")); }
    json!({ "ready": hb.is_empty(), "score": score, "hardBlocks": hb, "advisories": adv,
        "metrics": { "narrativeIntent": ni, "sceneStructure": ss, "references": rf, "dialogue": dl, "continuity": co, "technical": tc, "reviewOwnership": ro, "rightsAiCredit": rc } })
}

fn apply_handoff_command(agg: &Value, h: &Value) -> Result<CommandResult, ApiError> {
    assert_project_identity(agg, h)?;
    let hid = str_f(h, "id");
    let clars: Vec<Value> = get_arr(agg, "clarifications").into_iter().filter(|c| str_f(c, "handoffId") == hid).collect();
    let readiness = evaluate_handoff_readiness(h, &clars);
    let ready = bool_f(&readiness, "ready");
    let list = get_arr(agg, "handoffs");
    let mut nh = h.clone();
    if let Some(cur) = find_by_id(&list, hid) {
        let (cs, ns) = (str_f(cur, "status"), str_f(h, "status"));
        if cs != ns {
            let ok = match cs {
                "draft" => matches!(ns, "internal-story-review" | "cancelled"),
                "internal-story-review" => matches!(ns, "draft" | "ready-to-offer" | "cancelled"),
                "ready-to-offer" => matches!(ns, "offered-to-art" | "draft" | "cancelled"),
                "offered-to-art" => matches!(ns, "clarification-open" | "accepted-by-art" | "superseded" | "cancelled"),
                "clarification-open" => matches!(ns, "offered-to-art" | "accepted-by-art" | "superseded" | "cancelled"),
                "accepted-by-art" => matches!(ns, "production-started" | "superseded" | "cancelled"),
                "production-started" => matches!(ns, "superseded" | "cancelled"),
                _ => false,
            };
            if !ok { return Err(ApiError::bad_request(&format!("Illegal handoff transition: {cs} -> {ns}"))); }
            if ns == "accepted-by-art" {
                if !ready { return Err(bad_req_extra("인수인계 준비 조건이 충족되지 않았어요.", "readiness", readiness)); }
                if opt_str(h, "acceptedByAssignmentId").is_none() { return Err(ApiError::bad_request("Handoff acceptance requires an assignment identity.")); }
            }
            if let Some(o) = nh.as_object_mut() { o.insert("handoffRevision".into(), json!(i64_f(cur, "handoffRevision").unwrap_or(0) + 1)); }
        }
    }
    if matches!(str_f(&nh, "status"), "accepted-by-art" | "production-started") && !ready {
        return Err(bad_req_extra("인수인계 준비 조건이 충족되지 않았어요.", "readiness", readiness));
    }
    let mut next = agg.clone();
    set_arr(&mut next, "handoffs", upsert_by_id(&list, nh));
    Ok(CommandResult::with_derived(next, json!({ "readiness": readiness })))
}

pub fn evaluate_release_readiness(agg: &Value, plan: &Value) -> Value {
    let eps = get_arr(agg, "episodes");
    let ep = eps.iter().find(|e| str_f(e, "episodeId") == str_f(plan, "episodeId"));
    let sids: HashSet<String> = get_arr(agg, "submissions").into_iter().map(|s| str_f(&s, "id").into()).collect();
    let passed: HashSet<String> = str_vec(plan, "passedCheckKeys").into_iter().collect();
    let (reqs, src_subs, mut blk) = (str_vec(plan, "requiredCheckKeys"), str_vec(plan, "sourceSubmissionIds"), str_vec(plan, "blockers"));
    match ep {
        None => blk.push("회차 협업 데이터를 찾을 수 없어요.".into()),
        Some(e) => {
            if !bool_f(e, "jointProofApproved") { blk.push("공동 교정 승인이 완료되지 않았어요.".into()); }
            if !bool_f(e, "creditPreflightPassed") { blk.push("크레딧 사전 검사가 통과되지 않았어요.".into()); }
            if !bool_f(e, "publicationPreflightPassed") { blk.push("게시 규격 사전 검사가 통과되지 않았어요.".into()); }
        }
    }
    if src_subs.is_empty() { blk.push("게시 원본 제출본이 연결되지 않았어요.".into()); }
    else if src_subs.iter().any(|id| !sids.contains(id)) { blk.push("연결된 제출본 중 찾을 수 없는 항목이 있어요.".into()); }
    if str_f(plan, "title").trim().is_empty() { blk.push("플랫폼 회차 제목이 없어요.".into()); }
    if str_f(plan, "description").trim().is_empty() { blk.push("플랫폼 회차 소개가 없어요.".into()); }
    if plan.get("thumbnailRevisionRef").is_none_or(Value::is_null) { blk.push("썸네일 revision이 연결되지 않았어요.".into()); }
    let missing: Vec<String> = reqs.iter().filter(|k| !passed.contains(*k)).cloned().collect();
    let fixed_ok = [ep.is_some_and(|e| bool_f(e, "jointProofApproved")), ep.is_some_and(|e| bool_f(e, "creditPreflightPassed")), ep.is_some_and(|e| bool_f(e, "publicationPreflightPassed")), !src_subs.is_empty(), !str_f(plan, "title").trim().is_empty() && !str_f(plan, "description").trim().is_empty(), plan.get("thumbnailRevisionRef").is_some_and(|v| !v.is_null())].iter().filter(|&&b| b).count();
    let score = (((fixed_ok + reqs.len() - missing.len()) as f64 / (reqs.len() + 6) as f64) * 100.0).round().clamp(0.0, 100.0) as i64;
    json!({ "planId": str_f(plan, "id"), "score": score, "ready": blk.is_empty() && missing.is_empty(), "passedCheckKeys": passed.into_iter().collect::<Vec<_>>(), "missingCheckKeys": missing, "blockers": blk, "warnings": str_vec(plan, "warnings") })
}
