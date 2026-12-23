#![forbid(unsafe_code)]
//! 제작 협업 프로젝트 애그리게이트(v2) 생성·커밋·스코프·일정(CPM)·리스크 자동 평가 엔진.

use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};
use serde_json::{json, Map, Value};

use super::ledger::{is_valid_identity, stable_production_fingerprint, WorkAccess};
use crate::crypto::{format_iso8601_utc, parse_iso8601_ms};
use crate::http_types::percent_encode_component;
use crate::security_middleware::ApiError;

pub const HOUR_MS: i64 = 3_600_000;
pub const DAY_MS: i64 = 24 * HOUR_MS;

pub const COLLABORATION_MODELS: &[&str] = &[
    "solo", "co-creator", "story-led-commission", "art-led-commission",
    "adaptation", "studio-production", "anthology", "replacement",
];
pub const PRODUCTION_ROLE_TYPES: &[&str] = &[
    "story-lead", "writer", "adaptation-writer", "associate-writer", "storyboard-artist",
    "associate-artist", "art-lead", "line-artist", "colorist", "background-artist",
    "letterer", "localizer", "editor", "producer", "rights-reviewer", "assistant",
    "line-assistant", "flat-color-assistant", "shading-assistant", "background-assistant",
    "effect-assistant", "lettering-assistant", "vendor",
];
pub const DECISION_DOMAINS: &[&str] = &[
    "canon", "dialogue", "visual-direction", "character-design", "layout", "color",
    "lettering", "marketing", "publication", "schedule", "rights", "ai-use",
];
pub const REVIEW_LANES: &[&str] = &[
    "narrative", "canon-continuity", "visual-direction", "production",
    "lettering-localization", "accessibility", "rights-compliance", "client-publisher",
];
pub const STUDIO_DOC_ROLES: &[&str] = &[
    "story", "thumbnail", "lineart", "background", "color", "lettering", "final",
];
pub const BOARD_STATUSES: &[&str] = &[
    "draft", "needs-input", "ready", "in-progress", "internal-review", "external-review",
    "changes-requested", "conditionally-approved", "approved", "done", "blocked",
    "paused", "cancelled", "out-of-scope",
];
pub const CLOSED_TASK_STATUSES: &[&str] = &["approved", "done", "cancelled", "out-of-scope"];
pub const REVIEW_TASK_STATUSES: &[&str] = &[
    "internal-review", "external-review", "changes-requested", "conditionally-approved",
];
pub const ACTIVE_RISK_STATUSES: &[&str] = &["open", "monitoring", "mitigating", "occurred"];

pub struct CommandResult {
    pub aggregate: Value,
    pub derived: Option<Value>,
}

impl CommandResult {
    pub fn agg(aggregate: Value) -> Self { Self { aggregate, derived: None } }
    pub fn with_derived(aggregate: Value, derived: Value) -> Self { Self { aggregate, derived: Some(derived) } }
}

pub fn project_access_json(access: WorkAccess) -> Value {
    json!({
        "role": access.role, "view": access.view, "comment": access.comment, "edit": access.edit,
        "manage": access.manage_members, "manageMembers": access.manage_members, "owner": access.role == "owner",
    })
}

pub fn bad_req_extra(message: &str, key: &str, val: Value) -> ApiError {
    let mut m = Map::new();
    m.insert("statusCode".into(), json!(400));
    m.insert("error".into(), json!("Bad Request"));
    m.insert("message".into(), json!(message));
    m.insert(key.into(), val);
    ApiError::new(400, Value::Object(m))
}

pub fn fail_issues(message: &str, issues: Vec<String>) -> Result<(), ApiError> {
    if issues.is_empty() { Ok(()) } else { Err(bad_req_extra(message, "issues", json!(issues))) }
}

pub fn conflict_msg(message: &str) -> ApiError {
    ApiError::new(409, json!({ "statusCode": 409, "error": "Conflict", "message": message }))
}

pub fn conflict_extra(message: &str, key: &str, val: Value) -> ApiError {
    let mut m = Map::new();
    m.insert("statusCode".into(), json!(409));
    m.insert("error".into(), json!("Conflict"));
    m.insert("message".into(), json!(message));
    m.insert(key.into(), val);
    ApiError::new(409, Value::Object(m))
}

pub fn too_many_requests(message: &str) -> ApiError {
    ApiError::new(429, json!({ "statusCode": 429, "error": "Too Many Requests", "message": message }))
}

// --- 경량 JSON 필드 접근기 ---
pub fn str_f<'a>(v: &'a Value, k: &str) -> &'a str { v.get(k).and_then(Value::as_str).unwrap_or("") }
pub fn opt_str<'a>(v: &'a Value, k: &str) -> Option<&'a str> { v.get(k).and_then(Value::as_str) }
pub fn i64_f(v: &Value, k: &str) -> Option<i64> { v.get(k).and_then(Value::as_i64) }
pub fn f64_f(v: &Value, k: &str) -> Option<f64> { v.get(k).and_then(Value::as_f64) }
pub fn bool_f(v: &Value, k: &str) -> bool { v.get(k).and_then(Value::as_bool) == Some(true) }
pub fn str_vec(v: &Value, k: &str) -> Vec<String> {
    v.get(k).and_then(Value::as_array)
        .map(|a| a.iter().filter_map(|x| x.as_str().map(str::to_string)).collect())
        .unwrap_or_default()
}
pub fn get_arr(agg: &Value, k: &str) -> Vec<Value> {
    agg.get(k).and_then(Value::as_array).cloned().unwrap_or_default()
}
pub fn set_arr(agg: &mut Value, k: &str, items: Vec<Value>) {
    if let Some(o) = agg.as_object_mut() { o.insert(k.into(), Value::Array(items)); }
}
pub fn find_by_id<'a>(items: &'a [Value], id: &str) -> Option<&'a Value> {
    items.iter().find(|e| str_f(e, "id") == id)
}
pub fn upsert_by_id(items: &[Value], value: Value) -> Vec<Value> {
    let tid = str_f(&value, "id").to_string();
    let mut out = items.to_vec();
    if let Some(slot) = out.iter_mut().find(|e| str_f(e, "id") == tid) { *slot = value; } else { out.push(value); }
    out
}
pub fn duplicate_ids(items: &[Value]) -> Vec<String> {
    let (mut seen, mut dup_set, mut dups) = (HashSet::new(), HashSet::new(), Vec::new());
    for item in items {
        let id = str_f(item, "id");
        if !seen.insert(id) && dup_set.insert(id) { dups.push(id.to_string()); }
    }
    dups
}

// --- 원시 형식 및 스코프 검증 ---
pub fn is_valid_cover_url(raw: &str) -> bool {
    let t = raw.trim();
    if t.is_empty() || t.len() > 2_000_000 { return false; }
    if t.starts_with("https://") { t.len() > 8 && !t.chars().any(char::is_whitespace) }
    else { t.starts_with("data:image/") }
}
pub fn is_valid_digest(raw: &str) -> bool {
    if let Some(h) = raw.strip_prefix("sha256:") { h.len() == 64 && h.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f')) }
    else if let Some(h) = raw.strip_prefix("fnv1a64:") { h.len() == 16 && h.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f')) }
    else { false }
}
pub fn is_valid_currency(raw: &str) -> bool { raw.len() == 3 && raw.bytes().all(|b| b.is_ascii_uppercase()) }
pub fn is_valid_hhmm(raw: &str) -> bool {
    let b = raw.as_bytes();
    b.len() == 5 && b[2] == b':' && raw[0..2].parse::<u8>().is_ok_and(|h| h <= 23) && raw[3..5].parse::<u8>().is_ok_and(|m| m <= 59)
}
pub fn is_valid_timezone(raw: &str) -> bool {
    let t = raw.trim();
    if t.is_empty() || t.len() > 120 { return false; }
    matches!(t, "UTC" | "GMT" | "Etc/UTC" | "Etc/GMT")
        || (t.contains('/') && t.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'/' | b'_' | b'-' | b'+')))
}
pub fn is_valid_iso(raw: &str) -> bool { parse_iso8601_ms(raw).is_some() }

pub fn scope_order(kind: &str) -> Option<u8> {
    match kind {
        "project" => Some(0), "season" => Some(1), "episode" => Some(2), "scene" => Some(3),
        "scroll-segment" => Some(4), "cut" => Some(5), "layer-group" | "asset" | "deliverable" => Some(6),
        _ => None,
    }
}

pub fn validate_scope_ref(scope: &Value) -> Result<(), ApiError> {
    let kind = opt_str(scope, "kind").ok_or_else(|| ApiError::bad_request("scope.kind가 필요해요."))?;
    let order = scope_order(kind).ok_or_else(|| ApiError::bad_request("지원하지 않는 scope.kind예요."))?;
    let id = opt_str(scope, "id").ok_or_else(|| ApiError::bad_request("scope.id가 필요해요."))?;
    if !is_valid_identity(id) { return Err(ApiError::bad_request("scope.id 형식이 올바르지 않아요.")); }
    let ancs = scope.get("ancestors").and_then(Value::as_array)
        .ok_or_else(|| ApiError::bad_request("scope.ancestors는 배열이어야 해요."))?;
    if ancs.len() > 8 { return Err(ApiError::bad_request("scope.ancestors는 최대 8개까지 허용돼요.")); }
    let (mut prev, mut seen) = (-1_i16, HashSet::new());
    for anc in ancs {
        let (ak, aid) = (str_f(anc, "kind"), str_f(anc, "id"));
        if ak == "deliverable" || !is_valid_identity(aid) { return Err(ApiError::bad_request("scope ancestor 형식이 올바르지 않아요.")); }
        let ao = scope_order(ak).ok_or_else(|| ApiError::bad_request("scope ancestor kind가 올바르지 않아요."))? as i16;
        if ao <= prev || ao >= i16::from(order) || !seen.insert(format!("{ak}:{aid}")) {
            return Err(ApiError::bad_request("scope.ancestors 계층 순서가 올바르지 않아요."));
        }
        prev = ao;
    }
    Ok(())
}

pub fn scope_depth(scope: &Value) -> usize {
    scope.get("ancestors").and_then(Value::as_array).map_or(1, |a| a.len() + 1)
}
pub fn scope_contains(container: &Value, candidate: &Value) -> bool {
    if validate_scope_ref(container).is_err() || validate_scope_ref(candidate).is_err() { return false; }
    let (ck, cid) = (str_f(container, "kind"), str_f(container, "id"));
    if ck == str_f(candidate, "kind") && cid == str_f(candidate, "id") { return true; }
    candidate.get("ancestors").and_then(Value::as_array)
        .is_some_and(|a| a.iter().any(|x| str_f(x, "kind") == ck && str_f(x, "id") == cid))
}
pub fn scope_intersects(left: &Value, right: &Value) -> bool { scope_contains(left, right) || scope_contains(right, left) }
pub fn scope_key(scope: &Value) -> String {
    let mut parts: Vec<String> = scope.get("ancestors").and_then(Value::as_array)
        .map(|a| a.iter().map(|x| format!("{}:{}", str_f(x, "kind"), percent_encode_component(str_f(x, "id")))).collect())
        .unwrap_or_default();
    parts.push(format!("{}:{}", str_f(scope, "kind"), percent_encode_component(str_f(scope, "id"))));
    parts.join("/")
}
pub fn project_scope(project_id: &str) -> Value { json!({ "kind": "project", "id": project_id, "ancestors": [] }) }
pub fn episode_scope(project_id: &str, episode_id: &str) -> Value {
    json!({ "kind": "episode", "id": episode_id, "ancestors": [{ "kind": "project", "id": project_id }] })
}
pub fn episode_id_for_scope(scope: &Value) -> Option<String> {
    if str_f(scope, "kind") == "episode" { return opt_str(scope, "id").map(str::to_string); }
    scope.get("ancestors").and_then(Value::as_array)?
        .iter().find(|a| str_f(a, "kind") == "episode").and_then(|a| opt_str(a, "id")).map(str::to_string)
}

pub fn is_valid_revision_ref(v: &Value) -> bool {
    let Some(o) = v.as_object() else { return false };
    opt_str(v, "id").is_some_and(is_valid_identity)
        && opt_str(v, "lineage").is_some_and(|s| matches!(s, "narrative" | "visual" | "integrated"))
        && i64_f(v, "revision").is_some_and(|r| (1..=2_147_483_647).contains(&r))
        && opt_str(v, "digest").is_some_and(is_valid_digest)
        && opt_str(v, "createdAt").is_some_and(is_valid_iso)
        && o.get("productionSubmissionId").is_none_or(|s| s.as_str().is_some_and(is_valid_identity))
}
pub fn same_production_revision(l: &Value, r: &Value) -> bool {
    l.get("id") == r.get("id") && l.get("digest") == r.get("digest")
        && l.get("lineage") == r.get("lineage") && l.get("revision") == r.get("revision")
        && l.get("productionSubmissionId") == r.get("productionSubmissionId")
}
pub fn production_revision_key(v: &Value) -> String {
    json!([v.get("id"), v.get("digest"), v.get("lineage"), v.get("revision"), v.get("productionSubmissionId").unwrap_or(&Value::Null)]).to_string()
}
pub fn canonical_process_key(key: &str) -> &str {
    match key { "story" => "story-lock", "thumbnail" => "storyboard", other => other }
}

// --- 권한·당사자·타이밍 도우미 ---
pub fn assert_project_identity(agg: &Value, val: &Value) -> Result<(), ApiError> {
    if str_f(val, "projectId") != str_f(agg, "projectId") {
        return Err(ApiError::bad_request("명령의 프로젝트 식별자가 현재 프로젝트와 일치하지 않아요."));
    }
    Ok(())
}
pub fn actor_party_id(agg: &Value, actor_user_id: &str) -> Option<String> {
    agg.get("parties")?.as_array()?.iter()
        .find(|p| opt_str(p, "accountUserId") == Some(actor_user_id))
        .and_then(|p| opt_str(p, "id")).map(str::to_string)
}
pub fn active_actor_assignment_ids(agg: &Value, actor_user_id: &str) -> Vec<String> {
    let Some(pid) = actor_party_id(agg, actor_user_id) else { return Vec::new() };
    get_arr(agg, "assignments").into_iter()
        .filter(|a| str_f(a, "partyId") == pid && str_f(a, "status") == "active")
        .map(|a| str_f(&a, "id").to_string()).collect()
}
pub fn active_assignments(assignments: &[Value], at_ms: i64) -> Vec<&Value> {
    assignments.iter().filter(|a| {
        matches!(str_f(a, "status"), "active" | "onboarding")
            && parse_iso8601_ms(str_f(a, "startsAt")).is_some_and(|s| at_ms >= s)
            && opt_str(a, "endsAt").is_none_or(|e| parse_iso8601_ms(e).is_some_and(|em| at_ms <= em))
    }).collect()
}
pub fn assert_assignment_can_act(agg: &Value, actor_user_id: &str, assignment_id: &str) -> Result<(), ApiError> {
    let ok = actor_party_id(agg, actor_user_id).is_some_and(|pid| {
        get_arr(agg, "assignments").iter().any(|a| str_f(a, "id") == assignment_id && str_f(a, "partyId") == pid && str_f(a, "status") == "active")
    });
    if !ok { return Err(ApiError::forbidden("현재 사용자의 활성 역할 배정으로만 이 결정을 기록할 수 있어요.")); }
    Ok(())
}

pub fn normalize_task_timing(agg: &Value, task: &Value, at: &str) -> Value {
    let tasks = get_arr(agg, "tasks");
    let cur = find_by_id(&tasks, str_f(task, "id"));
    let st = str_f(task, "status");
    let changed = cur.map(|c| str_f(c, "status")) != Some(st);
    let mut o = task.as_object().cloned().unwrap_or_default();
    let pick = |k: &str| task.get(k).filter(|v| !v.is_null()).or_else(|| cur.and_then(|c| c.get(k)).filter(|v| !v.is_null())).cloned().unwrap_or(Value::Null);
    o.insert("plannedStartAt".into(), pick("plannedStartAt"));
    let bdue = pick("baselineDueAt");
    o.insert("baselineDueAt".into(), if bdue.is_null() { task.get("dueAt").cloned().unwrap_or(Value::Null) } else { bdue });
    let sca = if changed { json!(at) } else { let p = pick("statusChangedAt"); if p.is_null() { json!(at) } else { p } };
    o.insert("statusChangedAt".into(), sca);
    let sa = pick("startedAt");
    o.insert("startedAt".into(), if sa.is_null() && st == "in-progress" { json!(at) } else { sa });
    let ca = pick("completedAt");
    o.insert("completedAt".into(), if ca.is_null() && matches!(st, "approved" | "done") { json!(at) } else { ca });
    o.insert("progressPercent".into(), pick("progressPercent"));
    o.insert("remainingEstimateHours".into(), pick("remainingEstimateHours"));
    let lr = task.get("linkedRiskIds").filter(|v| v.is_array())
        .or_else(|| cur.and_then(|c| c.get("linkedRiskIds")).filter(|v| v.is_array()))
        .cloned().unwrap_or_else(|| json!([]));
    o.insert("linkedRiskIds".into(), lr);
    Value::Object(o)
}

// --- 애그리게이트 생성 및 커밋 ---
pub fn create_default_risk_policy(project_id: &str, at: &str) -> Value {
    json!({
        "id": format!("risk-policy:{project_id}"), "projectId": project_id, "timezone": "Asia/Seoul",
        "workdayEndLocal": "18:00", "dueSoonHours": 72, "blockedWarningHours": 24, "blockedCriticalHours": 48,
        "capacityWarningPercent": 85, "capacityCriticalPercent": 100, "defaultReviewSlaHours": 24,
        "minimumReadyBufferEpisodes": 2, "autoOpenSeverity": "high", "notificationCooldownHours": 24,
        "autoOpenStableHours": 2, "thresholdHysteresisPercent": 10, "autoResolveStableHours": 24,
        "autoOpenMinimumConfidence": "medium", "revision": 1, "updatedAt": at,
    })
}

#[allow(clippy::too_many_arguments)]
pub fn create_production_project_aggregate(
    project_id: &str, work_id: &str, organization_id: Option<&str>, title: &str,
    cover_image_url: Option<&str>, collaboration_model: &str, owner_party_id: &str,
    owner_user_id: &str, owner_display_name: &str, at: &str,
) -> Value {
    let mut m = Map::new();
    m.insert("modelVersion".into(), json!(2));
    m.insert("projectId".into(), json!(project_id));
    m.insert("workId".into(), json!(work_id));
    m.insert("organizationId".into(), json!(organization_id));
    m.insert("title".into(), json!(title.trim()));
    m.insert("coverImageUrl".into(), json!(cover_image_url));
    m.insert("collaborationModel".into(), json!(collaboration_model));
    m.insert("revision".into(), json!(0));
    m.insert("parties".into(), json!([{
        "id": owner_party_id, "accountUserId": owner_user_id, "legalIdentityRef": null,
        "publicDisplayName": owner_display_name, "internalDisplayName": owner_display_name,
        "contactPartyId": null, "agencyPartyId": null, "status": "active",
    }]));
    m.insert("assignments".into(), json!([{
        "id": format!("assignment:{owner_party_id}:producer"), "projectId": project_id,
        "partyId": owner_party_id, "roleType": "producer", "scope": project_scope(project_id),
        "startsAt": at, "endsAt": null, "capabilities": ["manage-project", "manage-members", "manage-policies"],
        "agreementRevisionRef": null, "publicCreditRole": null, "status": "active", "lead": true,
    }]));
    for k in [
        "authorityRules", "charters", "episodes", "handoffs", "clarifications", "branches",
        "mergeRequests", "reviewPolicies", "reviewDecisions", "tasks", "deliverables",
        "submissions", "studioRevisionLinks", "changeRequests", "scopePackages",
        "scopePackageRevisionArchive", "scopePackageAddenda", "contributions", "creditManifests",
        "rightsInterests", "compensationPlans", "projectBriefs", "seriesMasters", "seasonPlans",
        "episodePlans", "scenePlans", "cutPlans", "planningSnapshots", "assetRequirements",
        "riskSignals", "risks", "riskResponses", "riskAssessments", "decisions", "proposals",
        "agreements", "changeOrders", "contractMilestones", "deliveryRevisions", "invoices",
        "paymentRecords", "disputes", "resourceCalendars", "scheduleBaselines", "releasePlans",
        "externalReviewAccesses", "automationRules", "notificationPolicies", "notifications",
        "savedViews", "auditEvents",
    ] {
        m.insert(k.into(), Value::Array(Vec::new()));
    }
    m.insert("riskPolicy".into(), create_default_risk_policy(project_id, at));
    m.insert("createdAt".into(), json!(at));
    m.insert("updatedAt".into(), json!(at));
    Value::Object(m)
}

#[allow(clippy::too_many_arguments)]
pub fn commit_production_aggregate(
    current: &Value, expected_revision: i64, actor_party: Option<&str>, action: &str,
    target_type: &str, target_id: &str, before_digest: Option<&str>, after_digest: Option<&str>,
    at: &str, event_id: &str, mut mutated: Value,
) -> Result<Value, ApiError> {
    let cur_rev = i64_f(current, "revision").unwrap_or(0);
    if cur_rev != expected_revision {
        return Err(conflict_extra("제작 프로젝트가 다른 사용자에 의해 변경됐어요.", "currentRevision", json!(cur_rev)));
    }
    let (pid, wid) = (str_f(current, "projectId"), str_f(current, "workId"));
    if str_f(&mutated, "projectId") != pid || str_f(&mutated, "workId") != wid {
        return Err(ApiError::bad_request("프로젝트 식별자는 변경할 수 없어요."));
    }
    let next_rev = cur_rev + 1;
    let mut events = get_arr(&mutated, "auditEvents");
    events.push(json!({
        "id": event_id, "projectId": pid, "aggregateRevision": next_rev, "actorPartyId": actor_party,
        "action": action, "targetType": target_type, "targetId": target_id,
        "beforeDigest": before_digest, "afterDigest": after_digest, "reason": null, "occurredAt": at,
    }));
    if let Some(o) = mutated.as_object_mut() {
        o.insert("modelVersion".into(), json!(2));
        o.insert("revision".into(), json!(next_rev));
        o.insert("auditEvents".into(), Value::Array(events));
        o.insert("updatedAt".into(), json!(at));
    }
    Ok(mutated)
}

// --- 의존성 순환 탐지 및 일정(CPM) 계산 ---
pub fn detect_task_dependency_cycles(tasks: &[Value]) -> Vec<Vec<String>> {
    let graph: HashMap<&str, Vec<String>> = tasks.iter().map(|t| (str_f(t, "id"), str_vec(t, "dependencyTaskIds"))).collect();
    let (mut visiting, mut visited, mut stack, mut cycles) = (HashSet::new(), HashSet::new(), Vec::new(), Vec::new());
    fn visit<'a>(id: &'a str, g: &HashMap<&'a str, Vec<String>>, vg: &mut HashSet<String>, vd: &mut HashSet<String>, st: &mut Vec<String>, cyc: &mut Vec<Vec<String>>) {
        if vg.contains(id) {
            if let Some(pos) = st.iter().position(|x| x == id) { let mut c = st[pos..].to_vec(); c.push(id.into()); cyc.push(c); }
            return;
        }
        if vd.contains(id) { return; }
        vg.insert(id.into()); st.push(id.into());
        if let Some(deps) = g.get(id) {
            for d in deps { if let Some((&k, _)) = g.get_key_value(d.as_str()) { visit(k, g, vg, vd, st, cyc); } }
        }
        st.pop(); vg.remove(id); vd.insert(id.into());
    }
    for t in tasks { visit(str_f(t, "id"), &graph, &mut visiting, &mut visited, &mut stack, &mut cycles); }
    cycles
}

pub fn task_expected_hours(task: &Value) -> f64 {
    if CLOSED_TASK_STATUSES.contains(&str_f(task, "status")) { return 0.0; }
    let Some(e) = task.get("estimateHours").and_then(Value::as_object) else { return 0.0 };
    (e.get("optimistic").and_then(Value::as_f64).unwrap_or(0.0)
        + 4.0 * e.get("likely").and_then(Value::as_f64).unwrap_or(0.0)
        + e.get("pessimistic").and_then(Value::as_f64).unwrap_or(0.0)) / 6.0
}

pub fn production_schedule_readiness(agg: &Value) -> Value {
    let (tasks, asgns, cals) = (get_arr(agg, "tasks"), get_arr(agg, "assignments"), get_arr(agg, "resourceCalendars"));
    let active_ids: HashSet<&str> = asgns.iter().filter(|a| str_f(a, "status") == "active").map(|a| str_f(a, "id")).collect();
    let task_ids: HashSet<&str> = tasks.iter().map(|t| str_f(t, "id")).collect();
    let mut cal_map: HashMap<&str, Vec<&Value>> = HashMap::new();
    for c in &cals { cal_map.entry(str_f(c, "assignmentId")).or_default().push(c); }
    let valid_cals: HashSet<&str> = cal_map.into_iter().filter_map(|(aid, list)| {
        if list.len() != 1 { return None; }
        let c = list[0];
        let days: Vec<i64> = c.get("workingWeekdays").and_then(Value::as_array)?.iter().filter_map(Value::as_i64).collect();
        let dset: HashSet<i64> = days.iter().copied().collect();
        let ok = is_valid_timezone(str_f(c, "timezone"))
            && f64_f(c, "dailyHours").is_some_and(|d| d > 0.0 && d <= 24.0)
            && f64_f(c, "weeklyHours").is_some_and(|w| w > 0.0 && w <= 168.0)
            && !days.is_empty() && dset.len() == days.len() && dset.iter().all(|&d| (0..=6).contains(&d));
        ok.then_some(aid)
    }).collect();
    let (mut miss_est, mut miss_asgn, mut miss_cal, mut miss_dep) = (Vec::new(), Vec::new(), BTreeSet::new(), BTreeSet::new());
    for t in &tasks {
        if CLOSED_TASK_STATUSES.contains(&str_f(t, "status")) { continue; }
        let tid = str_f(t, "id");
        let est_ok = t.get("estimateHours").and_then(Value::as_object).is_some_and(|e| {
            matches!((e.get("optimistic").and_then(Value::as_f64), e.get("likely").and_then(Value::as_f64), e.get("pessimistic").and_then(Value::as_f64)),
                (Some(o), Some(l), Some(p)) if o >= 0.0 && o <= l && l <= p)
        });
        if !est_ok { miss_est.push(tid.to_string()); }
        let aids = str_vec(t, "assignmentIds");
        if aids.is_empty() || aids.iter().any(|id| !active_ids.contains(id.as_str())) { miss_asgn.push(tid.to_string()); }
        for id in &aids { if !valid_cals.contains(id.as_str()) { miss_cal.insert(id.clone()); } }
        for d in str_vec(t, "dependencyTaskIds") { if !task_ids.contains(d.as_str()) { miss_dep.insert(d); } }
    }
    let open_t: Vec<Value> = tasks.into_iter().filter(|t| !matches!(str_f(t, "status"), "cancelled" | "out-of-scope")).collect();
    let cyc: BTreeSet<String> = detect_task_dependency_cycles(&open_t).into_iter().flatten().collect();
    let complete = cyc.is_empty() && miss_est.is_empty() && miss_asgn.is_empty() && miss_cal.is_empty() && miss_dep.is_empty();
    json!({
        "complete": complete, "cycleTaskIds": cyc.into_iter().collect::<Vec<_>>(),
        "missingEstimateIds": miss_est, "missingAssignmentTaskIds": miss_asgn,
        "missingCalendarAssignmentIds": miss_cal.into_iter().collect::<Vec<_>>(),
        "missingDependencyIds": miss_dep.into_iter().collect::<Vec<_>>(),
    })
}

fn add_work_hours(start_ms: i64, hours: f64, assignees: usize) -> i64 {
    if hours <= 0.0 { return start_ms; }
    let mut rem = (hours / ((assignees.max(1) as f64) * 8.0)).ceil().max(1.0) as i64;
    let mut cur = start_ms;
    for _ in 0..3_660 {
        let wd = (cur.div_euclid(DAY_MS) + 4).rem_euclid(7);
        if wd != 0 && wd != 6 { rem -= 1; if rem <= 0 { break; } }
        cur += DAY_MS;
    }
    cur.div_euclid(DAY_MS) * DAY_MS + 18 * HOUR_MS
}

fn normal_cdf(x: f64) -> f64 {
    let (sign, ax) = (if x < 0.0 { -1.0 } else { 1.0 }, x.abs() / std::f64::consts::SQRT_2);
    let t = 1.0 / (1.0 + 0.3275911 * ax);
    let p = (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t;
    0.5 * (1.0 + sign * (1.0 - p * (-ax * ax).exp()))
}

pub fn derive_critical_path_schedule(agg: &Value, now_ms: i64) -> Value {
    let readiness = production_schedule_readiness(agg);
    let tasks: Vec<Value> = get_arr(agg, "tasks").into_iter().filter(|t| !matches!(str_f(t, "status"), "cancelled" | "out-of-scope")).collect();
    let by_id: HashMap<&str, &Value> = tasks.iter().map(|t| (str_f(t, "id"), t)).collect();
    let (mut succ, mut indeg): (HashMap<&str, Vec<&str>>, HashMap<&str, usize>) = (HashMap::new(), HashMap::new());
    for t in &tasks { let id = str_f(t, "id"); indeg.insert(id, 0); succ.insert(id, Vec::new()); }
    for t in &tasks {
        let id = str_f(t, "id");
        for d in str_vec(t, "dependencyTaskIds") {
            if let Some((&dk, _)) = by_id.get_key_value(d.as_str()) { *indeg.entry(id).or_default() += 1; succ.entry(dk).or_default().push(id); }
        }
    }
    let mut queue: Vec<&str> = indeg.iter().filter(|(_, &v)| v == 0).map(|(&k, _)| k).collect();
    queue.sort_unstable();
    let mut order = Vec::new();
    while !queue.is_empty() {
        let id = queue.remove(0); order.push(id);
        for &s in succ.get(id).map(Vec::as_slice).unwrap_or(&[]) {
            if let Some(d) = indeg.get_mut(s) { *d = d.saturating_sub(1); if *d == 0 { queue.push(s); } }
        }
        queue.sort_unstable();
    }
    let oset: HashSet<&str> = order.iter().copied().collect();
    let cyc: Vec<String> = tasks.iter().map(|t| str_f(t, "id")).filter(|id| !oset.contains(id)).map(str::to_string).collect();
    let (mut es, mut ee, mut ls, mut le) = (HashMap::new(), HashMap::new(), HashMap::new(), HashMap::new());
    for &id in &order {
        let s = str_vec(by_id[id], "dependencyTaskIds").iter().fold(0.0_f64, |a, d| a.max(*ee.get(d.as_str()).unwrap_or(&0.0)));
        es.insert(id, s); ee.insert(id, s + task_expected_hours(by_id[id]));
    }
    let proj_dur = ee.values().copied().fold(0.0_f64, f64::max);
    for &id in order.iter().rev() {
        let nx = succ.get(id).map(Vec::as_slice).unwrap_or(&[]);
        let e = if nx.is_empty() { proj_dur } else { nx.iter().fold(proj_dur, |a, s| a.min(*ls.get(s).unwrap_or(&proj_dur))) };
        le.insert(id, e); ls.insert(id, e - task_expected_hours(by_id[id]));
    }
    let (mut nodes, mut crit_ids, mut finish_ms) = (Vec::new(), Vec::new(), now_ms);
    for &id in &order {
        let (t, sh, eh) = (by_id[id], es[id], ee[id]);
        let float_h = (ls[id] - sh).max(0.0);
        let crit = float_h <= 0.01;
        if crit { crit_ids.push(id.to_string()); }
        let fs = now_ms + (sh * HOUR_MS as f64).round() as i64;
        let fe = if eh > sh { add_work_hours(fs, eh - sh, str_vec(t, "assignmentIds").len().max(1)) } else { fs };
        finish_ms = finish_ms.max(fe);
        nodes.push(json!({
            "task": t, "expectedHours": eh - sh, "earliestStartHours": sh, "earliestEndHours": eh,
            "latestStartHours": ls[id], "latestEndHours": le[id], "totalFloatHours": float_h, "critical": crit,
            "forecastStartAt": format_iso8601_utc(fs.max(0) as u64), "forecastEndAt": format_iso8601_utc(fe.max(0) as u64),
        }));
    }
    let release_at = get_arr(agg, "releasePlans").into_iter()
        .filter(|p| !matches!(str_f(p, "status"), "published" | "withdrawn"))
        .filter_map(|p| opt_str(&p, "scheduledAt").filter(|s| is_valid_iso(s)).map(str::to_string)).min();
    let complete = bool_f(&readiness, "complete");
    let margin_h = release_at.as_deref().filter(|_| complete).and_then(|r| parse_iso8601_ms(r).map(|rm| (rm - finish_ms) as f64 / HOUR_MS as f64));
    let conf = margin_h.map(|mh| {
        let var: f64 = crit_ids.iter().filter_map(|id| by_id.get(id.as_str())).map(|t| {
            if CLOSED_TASK_STATUSES.contains(&str_f(t, "status")) { return 0.0; }
            t.get("estimateHours").and_then(Value::as_object).map_or(0.0, |e| {
                ((e.get("pessimistic").and_then(Value::as_f64).unwrap_or(0.0) - e.get("optimistic").and_then(Value::as_f64).unwrap_or(0.0)) / 6.0).powi(2)
            })
        }).sum();
        let sd = var.sqrt();
        if sd <= 0.0 { if mh >= 0.0 { 100 } else { 0 } } else { (normal_cdf(mh / sd) * 100.0).clamp(0.0, 100.0).round() as i64 }
    });
    json!({
        "generatedAt": format_iso8601_utc(now_ms.max(0) as u64), "inputReadiness": readiness, "nodes": nodes,
        "criticalTaskIds": crit_ids, "cycleTaskIds": cyc, "projectDurationHours": proj_dur,
        "projectFinishAt": format_iso8601_utc(finish_ms.max(0) as u64),
        "releaseAt": release_at, "marginHours": margin_h, "confidencePercent": conf,
    })
}

fn sev_score(s: i64) -> &'static str { if s >= 85 { "critical" } else if s >= 70 { "high" } else if s >= 30 { "warning" } else { "watch" } }
fn sev_rank(s: &str) -> u8 { match s { "critical" => 3, "high" => 2, "warning" => 1, _ => 0 } }

/// 자동 리스크 평가(`evaluateRiskAggregate`).
pub fn evaluate_risk_aggregate(agg: &Value, at: &str) -> (Value, Value) {
    let (now_ms, pid) = (parse_iso8601_ms(at).unwrap_or(0), str_f(agg, "projectId"));
    let pol = agg.get("riskPolicy").filter(|v| v.is_object()).cloned().unwrap_or_else(|| create_default_risk_policy(pid, at));
    let (due_soon_h, blk_w, blk_c) = (i64_f(&pol, "dueSoonHours").unwrap_or(72), i64_f(&pol, "blockedWarningHours").unwrap_or(24), i64_f(&pol, "blockedCriticalHours").unwrap_or(48));
    let (sla_h, min_buf, open_rank, res_h) = (i64_f(&pol, "defaultReviewSlaHours").unwrap_or(24), i64_f(&pol, "minimumReadyBufferEpisodes").unwrap_or(2), sev_rank(str_f(&pol, "autoOpenSeverity")), i64_f(&pol, "autoResolveStableHours").unwrap_or(24));
    let (tasks, episodes) = (get_arr(agg, "tasks"), get_arr(agg, "episodes"));
    let prev_sigs: HashMap<String, Value> = get_arr(agg, "riskSignals").into_iter().map(|s| (str_f(&s, "fingerprint").into(), s)).collect();
    let (mut seen_fps, mut signals) = (HashSet::new(), Vec::new());

    let mut add_sig = |rule: &str, scope: Value, et: &str, eid: &str, cat: &str, sc: i64, title: String, sum: String, at_ids: Vec<String>, ae_ids: Vec<String>, am_ids: Vec<String>| {
        let fp = stable_production_fingerprint(&json!({ "projectId": pid, "ruleKey": rule, "sourceEntityType": et, "sourceEntityId": eid, "affectedEpisodeIds": &ae_ids }));
        seen_fps.insert(fp.clone());
        let prior = prev_sigs.get(&fp);
        let sev = sev_score(sc);
        let sup = if sev == "critical" { Value::Null } else {
            prior.and_then(|p| p.get("suppression")).filter(|s| s.is_object() && opt_str(s, "expiresAt").is_none_or(|e| parse_iso8601_ms(e).is_some_and(|em| em > now_ms))).cloned().unwrap_or(Value::Null)
        };
        let sid = prior.and_then(|p| opt_str(p, "id")).map(str::to_string).unwrap_or_else(|| format!("risk-signal:{}", fp.trim_start_matches("fnv1a64:")));
        signals.push(json!({
            "id": sid, "projectId": pid, "fingerprint": fp, "ruleKey": rule, "scope": scope, "sourceEntityType": et,
            "sourceEntityId": eid, "category": cat, "severity": sev, "priorityScore": sc, "confidence": "high",
            "title": title, "summary": sum, "evidence": [], "affectedTaskIds": at_ids, "affectedEpisodeIds": ae_ids,
            "affectedMilestoneIds": am_ids, "linkedRiskId": prior.and_then(|p| p.get("linkedRiskId")).cloned().unwrap_or(Value::Null),
            "state": if sup.is_null() { "active" } else { "suppressed" },
            "firstDetectedAt": prior.and_then(|p| opt_str(p, "firstDetectedAt")).unwrap_or(at),
            "lastDetectedAt": at, "clearedAt": null, "suppression": sup,
        }));
    };

    for t in &tasks {
        let st = str_f(t, "status");
        if CLOSED_TASK_STATUSES.contains(&st) { continue; }
        let (tid, title, scope) = (str_f(t, "id"), str_f(t, "title"), t.get("scope").cloned().unwrap_or_else(|| project_scope(pid)));
        let ep_v: Vec<String> = episode_id_for_scope(&scope).into_iter().collect();
        let ms_v: Vec<String> = opt_str(t, "sourceAgreementMilestoneId").map(str::to_string).into_iter().collect();
        if let Some(due_ms) = opt_str(t, "dueAt").and_then(parse_iso8601_ms) {
            if due_ms < now_ms {
                let oh = ((now_ms - due_ms) / HOUR_MS).max(0);
                add_sig("task.overdue", scope.clone(), "task", tid, "schedule", (80 + (oh / 8).min(10)).clamp(85, 100), format!("{title} 마감 초과"), format!("{oh}시간 초과"), vec![tid.into()], ep_v.clone(), ms_v);
            } else if str_vec(t, "assignmentIds").is_empty() && (due_ms - now_ms) / HOUR_MS <= 168 {
                let rh = (due_ms - now_ms) / HOUR_MS;
                add_sig("assignment.unowned-due-soon", scope.clone(), "task", tid, "capacity", if rh <= due_soon_h { 72 } else { 48 }, format!("{title} 담당자 미배정"), format!("마감까지 {rh}시간"), vec![tid.into()], ep_v.clone(), vec![]);
            }
        }
        let since = opt_str(t, "statusChangedAt").and_then(parse_iso8601_ms).unwrap_or(now_ms);
        let h = ((now_ms - since) / HOUR_MS).max(0);
        if matches!(st, "blocked" | "needs-input") && h >= blk_w {
            add_sig("task.blocked-age", scope.clone(), "task", tid, "communication", if h >= blk_c { 72 } else { 48 }, format!("{title} 차단 장기화"), format!("{h}시간 차단"), vec![tid.into()], ep_v.clone(), vec![]);
        }
        if matches!(st, "internal-review" | "external-review") && h > sla_h {
            add_sig("review.sla-breach", scope, "review", tid, "review", (48 + ((h - sla_h) / 4)).min(100), format!("{title} 검수 응답 지연"), format!("검수 대기 {h}시간"), vec![tid.into()], ep_v, vec![]);
        }
    }
    let active_eps: Vec<&Value> = episodes.iter().filter(|e| !matches!(str_f(e, "state"), "published" | "cancelled")).collect();
    let ready_buf = active_eps.iter().filter(|e| str_f(e, "state") == "publish-ready" || (bool_f(e, "jointProofApproved") && bool_f(e, "publicationPreflightPassed"))).count() as i64;
    if !active_eps.is_empty() && ready_buf < min_buf {
        if let Some(pt) = tasks.iter().find(|t| str_f(t, "processKey") == "publication" && !CLOSED_TASK_STATUSES.contains(&str_f(t, "status")) && opt_str(t, "dueAt").is_some()) {
            add_sig("episode.buffer-low", project_scope(pid), "project", pid, "schedule", 50, "연재 준비 버퍼 부족".into(), format!("준비 {ready_buf}회 · 기준 {min_buf}회"), vec![str_f(pt, "id").into()], vec![], vec![]);
        }
    }
    for (fp, prior) in &prev_sigs {
        if !seen_fps.contains(fp) {
            let mut cl = prior.clone();
            if let Some(o) = cl.as_object_mut() { o.insert("state".into(), json!("cleared")); if o.get("clearedAt").is_none_or(Value::is_null) { o.insert("clearedAt".into(), json!(at)); } }
            signals.push(cl);
        }
    }
    let cur_risks = get_arr(agg, "risks");
    let mut risks_map: BTreeMap<String, Value> = cur_risks.iter().filter(|r| str_f(r, "source") != "automatic").map(|r| (str_f(r, "id").into(), r.clone())).collect();
    let auto_old: HashMap<String, Value> = cur_risks.into_iter().filter(|r| str_f(r, "source") == "automatic").map(|r| (str_f(&r, "id").into(), r)).collect();
    let mut touched = HashSet::new();
    for sig in &mut signals {
        if str_f(sig, "state") != "active" { continue; }
        let (sev, rule) = (str_f(sig, "severity").to_string(), str_f(sig, "ruleKey").to_string());
        let occ = rule.ends_with("overdue") || rule == "preflight.blocker";
        let rid = format!("risk:auto:{}", str_f(sig, "fingerprint").trim_start_matches("fnv1a64:"));
        let ex = auto_old.get(&rid);
        if ex.is_none() && sev_rank(&sev) < open_rank && !occ { continue; }
        touched.insert(rid.clone());
        if let Some(o) = sig.as_object_mut() { o.insert("linkedRiskId".into(), json!(&rid)); }
        let (pr, im) = (if occ || sev == "critical" { 5 } else if sev == "high" { 4 } else { 3 }, if sev == "critical" { 5 } else if sev == "high" { 4 } else { 3 });
        let due = format_iso8601_utc((now_ms + 24 * HOUR_MS).max(0) as u64);
        let mut ro = Map::new();
        for (k, v) in [
            ("id", json!(&rid)), ("projectId", json!(pid)),
            ("revision", json!(ex.and_then(|e| i64_f(e, "revision")).unwrap_or(1))),
            ("scope", sig["scope"].clone()), ("category", sig["category"].clone()),
            ("source", json!("automatic")), ("signalIds", json!([sig["id"]])),
            ("title", sig["title"].clone()), ("description", sig["summary"].clone()),
            ("probability", json!(pr)), ("impact", json!(im)), ("exposureScore", json!(pr * im)),
            ("severity", json!(sev)), ("priorityScore", sig["priorityScore"].clone()),
            ("ownerAssignmentId", ex.and_then(|e| e.get("ownerAssignmentId")).cloned().unwrap_or(Value::Null)),
            ("causeCodes", json!([rule])), ("earlySignals", json!([])),
            ("mitigation", json!(ex.and_then(|e| opt_str(e, "mitigation")).unwrap_or("원인을 확인하고 담당자·일정·범위를 조정해요."))),
            ("contingency", json!(ex.and_then(|e| opt_str(e, "contingency")).unwrap_or("작업 분할·외주·일정 조정을 검토해요."))),
            ("trigger", sig["summary"].clone()), ("affectedTaskIds", sig["affectedTaskIds"].clone()),
            ("affectedEpisodeIds", sig["affectedEpisodeIds"].clone()),
            ("affectedMilestoneIds", sig["affectedMilestoneIds"].clone()),
            ("baselineDueAt", Value::Null), ("forecastDueAt", Value::Null), ("varianceHours", Value::Null),
            ("status", json!(if occ { "occurred" } else { ex.map(|e| str_f(e, "status")).unwrap_or("open") })),
            ("dueAt", json!(&due)), ("responseDueAt", json!(&due)), ("nextReviewAt", json!(&due)),
            ("acceptedReason", Value::Null), ("dismissedReason", Value::Null), ("resolutionSummary", Value::Null),
            ("detectedAt", json!(ex.and_then(|e| opt_str(e, "detectedAt")).unwrap_or(at))),
            ("lastEvaluatedAt", json!(at)), ("occurredAt", if occ { json!(at) } else { Value::Null }),
            ("resolvedAt", Value::Null), ("closedAt", Value::Null),
            ("createdAt", json!(ex.and_then(|e| opt_str(e, "createdAt")).unwrap_or(at))),
            ("updatedAt", json!(at)),
        ] {
            ro.insert(k.into(), v);
        }
        risks_map.insert(rid.clone(), Value::Object(ro));
    }
    for (rid, mut old) in auto_old {
        if touched.contains(&rid) { continue; }
        let st = str_f(&old, "status");
        if ACTIVE_RISK_STATUSES.contains(&st) && st != "occurred" {
            let sids = str_vec(&old, "signalIds");
            if !sids.is_empty() && sids.iter().all(|sid| signals.iter().find(|s| str_f(s, "id") == sid).is_some_and(|s| str_f(s, "state") == "cleared" && opt_str(s, "clearedAt").and_then(parse_iso8601_ms).is_some_and(|cm| now_ms - cm >= res_h * HOUR_MS))) {
                if let Some(o) = old.as_object_mut() { o.insert("status".into(), json!("resolved")); o.insert("resolvedAt".into(), json!(at)); o.insert("updatedAt".into(), json!(at)); }
            }
        }
        risks_map.insert(rid, old);
    }
    let risks: Vec<Value> = risks_map.into_values().collect();
    let mut r_by_task: HashMap<String, Vec<String>> = HashMap::new();
    for r in &risks {
        if matches!(str_f(r, "status"), "resolved" | "dismissed" | "closed") { continue; }
        for tid in str_vec(r, "affectedTaskIds") { r_by_task.entry(tid).or_default().push(str_f(r, "id").into()); }
    }
    let updated_tasks: Vec<Value> = tasks.into_iter().map(|mut t| {
        let ids = r_by_task.get(str_f(&t, "id")).cloned().unwrap_or_default();
        if let Some(o) = t.as_object_mut() { o.insert("linkedRiskIds".into(), json!(ids)); }
        t
    }).collect();
    let assessments: Vec<Value> = risks.iter().filter(|r| ACTIVE_RISK_STATUSES.contains(&str_f(r, "status"))).map(|r| {
        let d = stable_production_fingerprint(&json!({ "riskId": r["id"], "revision": r["revision"], "evaluatedAt": at }));
        json!({ "id": format!("risk-assessment:{}", d.trim_start_matches("fnv1a64:")), "projectId": pid, "riskId": r["id"],
            "signalIds": r["signalIds"], "probability": r["probability"], "impact": r["impact"], "exposureScore": r["exposureScore"],
            "priorityScore": r["priorityScore"], "confidence": "medium", "rationale": [], "assessedAt": at })
    }).collect();
    let act_r: Vec<&Value> = risks.iter().filter(|r| ACTIVE_RISK_STATUSES.contains(&str_f(r, "status"))).collect();
    let aff_eps: HashSet<String> = act_r.iter().flat_map(|r| str_vec(r, "affectedEpisodeIds")).collect();
    let summary = json!({
        "critical": act_r.iter().filter(|r| str_f(r, "severity") == "critical").count(),
        "high": act_r.iter().filter(|r| str_f(r, "severity") == "high").count(),
        "warning": act_r.iter().filter(|r| str_f(r, "severity") == "warning").count(),
        "actualOverdue": signals.iter().filter(|s| str_f(s, "state") == "active" && str_f(s, "ruleKey").ends_with("overdue")).count(),
        "forecastSlip": signals.iter().filter(|s| str_f(s, "state") == "active" && str_f(s, "ruleKey") == "task.forecast-slip").count(),
        "blocked": signals.iter().filter(|s| str_f(s, "state") == "active" && str_f(s, "ruleKey") == "task.blocked-age").count(),
        "affectedEpisodeCount": aff_eps.len(),
    });
    let mut next = agg.clone();
    set_arr(&mut next, "tasks", updated_tasks);
    set_arr(&mut next, "riskSignals", signals);
    set_arr(&mut next, "risks", risks);
    set_arr(&mut next, "riskAssessments", assessments);
    let derived = json!({ "riskSummary": summary, "evaluatedAt": at,
        "scheduleConfidence": if detect_task_dependency_cycles(&get_arr(&next, "tasks")).is_empty() { "medium" } else { "low" } });
    (next, derived)
}

// --- 작업 상태 전이 및 산출물·선행 입력 증명 공용 헬퍼 ---
pub fn task_transition_ok(from: &str, to: &str) -> bool {
    match from {
        "draft" => matches!(to, "needs-input" | "ready" | "cancelled" | "out-of-scope"),
        "needs-input" => matches!(to, "ready" | "blocked" | "cancelled" | "out-of-scope"),
        "ready" => matches!(to, "in-progress" | "blocked" | "paused" | "cancelled" | "out-of-scope"),
        "in-progress" => matches!(to, "internal-review" | "blocked" | "paused" | "cancelled"),
        "internal-review" => matches!(to, "changes-requested" | "external-review" | "conditionally-approved" | "approved" | "blocked"),
        "external-review" => matches!(to, "changes-requested" | "conditionally-approved" | "approved" | "blocked"),
        "changes-requested" => matches!(to, "in-progress" | "blocked" | "cancelled"),
        "conditionally-approved" => matches!(to, "approved" | "changes-requested" | "blocked"),
        "approved" => matches!(to, "done" | "changes-requested"),
        "blocked" => matches!(to, "needs-input" | "ready" | "in-progress" | "cancelled"),
        "paused" => matches!(to, "ready" | "in-progress" | "cancelled"),
        _ => false,
    }
}

pub fn transition_task(task: &Value, target: &str, completed: &HashSet<String>) -> Result<Value, String> {
    let from = str_f(task, "status");
    if !task_transition_ok(from, target) { return Err(format!("Illegal production task transition: {from} -> {target}")); }
    if target == "in-progress" {
        let missing: Vec<String> = str_vec(task, "dependencyTaskIds").into_iter().filter(|id| !completed.contains(id)).collect();
        if !missing.is_empty() { return Err(format!("Task dependencies are incomplete: {}", missing.join(", "))); }
        if task.get("inputRevisionRefs").and_then(Value::as_array).is_none_or(Vec::is_empty) {
            return Err("Task requires pinned input revisions before work starts.".into());
        }
    }
    if matches!(target, "approved" | "done") && str_vec(task, "outputDeliverableIds").is_empty() {
        return Err("An approved task must have a deliverable.".into());
    }
    let mut next = task.clone();
    if let Some(o) = next.as_object_mut() { o.insert("status".into(), json!(target)); }
    Ok(next)
}

fn current_task_subs(task: &Value, agg: &Value) -> Option<Vec<Value>> {
    let (inputs, outs) = (task.get("inputRevisionRefs")?.as_array()?, str_vec(task, "outputDeliverableIds"));
    if inputs.is_empty() || outs.is_empty() { return None; }
    let (pid, dels, subs) = (str_f(task, "projectId"), get_arr(agg, "deliverables"), get_arr(agg, "submissions"));
    let mut out = Vec::with_capacity(outs.len());
    for did in outs {
        let del = find_by_id(&dels, &did).filter(|d| str_f(d, "projectId") == pid)?;
        let cid = opt_str(del, "currentSubmissionId")?;
        let sub = subs.iter().find(|s| str_f(s, "id") == cid && str_f(s, "projectId") == pid && str_f(s, "deliverableId") == did)?;
        let sin = sub.get("inputRevisionRefs")?.as_array()?;
        if !inputs.iter().all(|inp| sin.iter().any(|r| same_production_revision(r, inp))) { return None; }
        out.push(sub.clone());
    }
    Some(out)
}

pub fn task_has_approved_outputs(task: &Value, agg: &Value) -> bool {
    let Some(subs) = current_task_subs(task, agg) else { return false };
    let dels = get_arr(agg, "deliverables");
    subs.iter().all(|s| str_f(s, "status") == "approved" && dels.iter().any(|d| str_f(d, "id") == str_f(s, "deliverableId") && opt_str(d, "approvedSubmissionId") == Some(str_f(s, "id"))))
}

pub fn task_has_review_outputs(task: &Value, agg: &Value) -> bool {
    current_task_subs(task, agg).is_some_and(|subs| subs.iter().all(|s| matches!(str_f(s, "status"), "submitted" | "in-review" | "approved")))
}

pub fn task_has_dep_inputs(task: &Value, agg: &Value) -> bool {
    let tasks = get_arr(agg, "tasks");
    let inputs = task.get("inputRevisionRefs").and_then(Value::as_array).map(Vec::as_slice).unwrap_or(&[]);
    str_vec(task, "dependencyTaskIds").iter().all(|did| {
        find_by_id(&tasks, did).is_some_and(|dep| {
            matches!(str_f(dep, "status"), "approved" | "done") && task_has_approved_outputs(dep, agg)
                && current_task_subs(dep, agg).is_some_and(|subs| subs.iter().all(|s| inputs.iter().any(|i| same_production_revision(i, &s["revisionRef"]))))
        })
    })
}
