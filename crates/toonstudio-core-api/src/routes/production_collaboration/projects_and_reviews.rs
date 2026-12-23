#![forbid(unsafe_code)]
//! `ProductionCollaborationController` 8개 HTTP 엔드포인트 및 42개 도메인 커맨드 통합 디스패처.

use std::collections::{BTreeMap, HashMap, HashSet};
use std::sync::Mutex;

use serde_json::{json, Map, Value};

use super::commands_ops_governance::handle_ops_governance_command;
use super::commands_planning_collab::{evaluate_release_readiness, handle_planning_collab_command};
use super::commands_workflow_review::{
    apply_resubmit_for_review, assert_task_and_workflow_safety, handle_workflow_review_command,
};
use super::gzip_response::conditional_gzip_json;
use super::ledger::{
    cap_receipt_map, no_store_json, now_ms, parse_json_object, require_identity, require_uuid,
    resolve_production_actor, resolve_work_access, stable_production_fingerprint,
    IdempotencyReceipt, ProductionCollaborationLedger, WorkAccess,
};
use super::project_aggregate::{
    actor_party_id, bool_f, commit_production_aggregate, conflict_extra, conflict_msg,
    create_production_project_aggregate, derive_critical_path_schedule, episode_id_for_scope,
    evaluate_risk_aggregate, f64_f, find_by_id, get_arr, i64_f, is_valid_cover_url, opt_str,
    project_access_json, set_arr, str_f, str_vec, too_many_requests, upsert_by_id, CommandResult,
    CLOSED_TASK_STATUSES, COLLABORATION_MODELS, DAY_MS, REVIEW_TASK_STATUSES,
};
use crate::crypto::{
    constant_time_eq, format_iso8601_utc, parse_iso8601_ms, random_uuid_v4, sha256_hex,
};
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::routes::domain_store::Ledger;
use crate::routes::CoreState;
use crate::security_middleware::{database_unavailable_503, ApiError, RequestContext};

const MAX_EXTERNAL_REVIEW_RESPONSES: usize = 1_000;
const EXTERNAL_REVIEW_WINDOW_MS: i64 = 10 * 60 * 1_000;
const MAX_EXTERNAL_REVIEW_PER_WINDOW: usize = 60;

fn with_ledger<R>(
    state: &CoreState, ledger: &Mutex<ProductionCollaborationLedger>, read: bool,
    op: impl FnOnce(&mut ProductionCollaborationLedger) -> Result<R, ApiError>,
) -> Result<R, ApiError> {
    state.journal.run(state, ledger, read, || {
        let mut data = ledger.lock().map_err(|_| database_unavailable_503(ProductionCollaborationLedger::NAME))?;
        op(&mut data)
    })
}

pub fn handle(
    state: &CoreState, ledger: &Mutex<ProductionCollaborationLedger>, req: &HttpRequest, ctx: &RequestContext, segs: &[&str],
) -> Result<Option<HttpResponse>, ApiError> {
    let lower: Vec<String> = segs.iter().map(|s| s.to_ascii_lowercase()).collect();
    let lref: Vec<&str> = lower.iter().map(String::as_str).collect();
    match (&req.method, lref.as_slice()) {
        (HttpMethod::Post, ["projects"]) => create_project(state, ledger, req, ctx).map(Some),
        (HttpMethod::Get | HttpMethod::Head, ["projects"]) => list_projects(state, ledger, ctx).map(Some),
        (HttpMethod::Get | HttpMethod::Head, ["inbox"]) => get_personal_inbox(state, ledger, ctx).map(Some),
        (HttpMethod::Get | HttpMethod::Head, ["projects", _]) => get_project(state, ledger, req, ctx, segs[1]).map(Some),
        (HttpMethod::Get | HttpMethod::Head, ["works", _, "project"]) => get_project_by_work(state, ledger, req, ctx, segs[1]).map(Some),
        (HttpMethod::Get | HttpMethod::Head, ["public-reviews", _, _]) => get_external_review(state, ledger, req, segs[1], segs[2]).map(Some),
        (HttpMethod::Post, ["public-reviews", _, _, "responses"]) => submit_external_review(state, ledger, req, segs[1], segs[2]).map(Some),
        (HttpMethod::Post, ["projects", _, "commands"]) => execute_command(state, ledger, req, ctx, segs[1]).map(Some),
        _ => Ok(None),
    }
}

fn create_project(state: &CoreState, ledger: &Mutex<ProductionCollaborationLedger>, req: &HttpRequest, ctx: &RequestContext) -> Result<HttpResponse, ApiError> {
    let actor = resolve_production_actor(state, ctx, "로그인이 필요해요.")?;
    let body = parse_json_object(req)?;
    let project_id = require_identity(body.get("projectId").and_then(Value::as_str).unwrap_or(""), "projectId")?;
    let work_id = require_identity(body.get("workId").and_then(Value::as_str).unwrap_or(""), "workId")?;
    let org_id = match body.get("organizationId") {
        None | Some(Value::Null) => None,
        Some(Value::String(s)) => Some(require_identity(s, "organizationId")?),
        _ => return Err(ApiError::bad_request("organizationId 형식이 올바르지 않아요.")),
    };
    let title = body.get("title").and_then(Value::as_str).map(str::trim).unwrap_or("").to_string();
    if title.is_empty() || title.chars().count() > 240 { return Err(ApiError::bad_request("title은 1~240자로 입력해야 해요.")); }
    let collab_model = body.get("collaborationModel").and_then(Value::as_str).unwrap_or("").to_string();
    if !COLLABORATION_MODELS.contains(&collab_model.as_str()) { return Err(ApiError::bad_request("collaborationModel이 올바르지 않아요.")); }
    let owner_party_id = require_identity(body.get("ownerPartyId").and_then(Value::as_str).unwrap_or(""), "ownerPartyId")?;
    let owner_display_name = body.get("ownerDisplayName").and_then(Value::as_str).map(str::trim).unwrap_or("").to_string();
    if owner_display_name.is_empty() || owner_display_name.chars().count() > 120 { return Err(ApiError::bad_request("ownerDisplayName은 1~120자로 입력해야 해요.")); }
    let mutation_id = require_uuid(body.get("clientMutationId"), "clientMutationId")?;
    let explicit_cover: Option<Option<String>> = match body.get("coverImageUrl") {
        None => None,
        Some(Value::Null) => Some(None),
        Some(Value::String(s)) if is_valid_cover_url(s) => Some(Some(s.trim().to_string())),
        _ => return Err(ApiError::bad_request("표지 이미지는 https URL 또는 data:image URL이어야 해요.")),
    };
    let work_cover = {
        let guard = state.creator_studio.inner.read().map_err(|_| database_unavailable_503("creator_studio"))?;
        let work = guard.works.get(&work_id).ok_or_else(|| ApiError::not_found("연결할 작품을 찾을 수 없어요."))?;
        if work.author_id != actor.id { return Err(ApiError::forbidden("작품 소유자만 제작 프로젝트를 만들 수 있어요.")); }
        work.content.get("cover").or_else(|| work.content.get("coverImageUrl"))
            .and_then(Value::as_str).map(str::trim).filter(|s| is_valid_cover_url(s)).map(str::to_string)
    };
    let cover_image_url = match explicit_cover { Some(v) => v, None => work_cover };
    let req_digest = stable_production_fingerprint(&Value::Object(body));
    let resp = with_ledger(state, ledger, false, |data| {
        let rkey = format!("{project_id}:{}:{mutation_id}", actor.id);
        if let Some(rcpt) = data.project_receipts.get(&rkey) {
            if rcpt.request_digest != req_digest { return Err(conflict_msg("같은 명령 식별자가 다른 내용에 이미 사용됐어요.")); }
            return Ok(rcpt.response.clone());
        }
        if data.projects.contains_key(&project_id) { return Err(conflict_msg("같은 제작 프로젝트 식별자가 이미 사용 중이에요.")); }
        if data.project_by_work.contains_key(&work_id) { return Err(conflict_msg("이 작품에는 이미 제작 프로젝트가 연결되어 있어요.")); }
        let at = format_iso8601_utc(now_ms());
        let initial = create_production_project_aggregate(&project_id, &work_id, org_id.as_deref(), &title, cover_image_url.as_deref(), &collab_model, &owner_party_id, &actor.id, &owner_display_name, &at);
        let after_dig = stable_production_fingerprint(&initial);
        let agg = commit_production_aggregate(&initial, 0, Some(&owner_party_id), "project-created", "project", &project_id, None, Some(&after_dig), &at, &random_uuid_v4(), initial.clone())?;
        let response = json!({ "aggregate": agg });
        data.projects.insert(project_id.clone(), agg);
        data.project_by_work.insert(work_id.clone(), project_id.clone());
        cap_receipt_map(&mut data.project_receipts);
        data.project_receipts.insert(rkey, IdempotencyReceipt { request_digest: req_digest, response: response.clone(), created_at: at });
        Ok(response)
    })?;
    Ok(no_store_json(201, &resp))
}

// --- 2. GET /api/production/projects ---
fn list_projects(
    state: &CoreState,
    ledger: &Mutex<ProductionCollaborationLedger>,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let actor = resolve_production_actor(state, ctx, "로그인이 필요해요.")?;
    let now = now_ms() as i64;
    let accessible = with_ledger(state, ledger, true, |data| {
        let mut list = Vec::new();
        for agg in data.projects.values() {
            let wid = str_f(agg, "workId");
            if let Some(acc) = resolve_work_access(state, wid, &actor.id).filter(|a| a.view) {
                list.push((agg.clone(), acc));
            }
        }
        Ok(list)
    })?;
    let mut projects: Vec<(i64, i64, String, Value)> = accessible.into_iter().map(|(agg, acc)| {
        let tasks = get_arr(&agg, "tasks");
        let open: Vec<&Value> = tasks.iter().filter(|t| !CLOSED_TASK_STATUSES.contains(&str_f(t, "status"))).collect();
        let mut pub_dues: Vec<i64> = open.iter()
            .filter(|t| {
                let pk = str_f(t, "processKey").to_ascii_lowercase();
                pk.contains("publication") || pk.contains("publish") || pk.contains("release")
            })
            .filter_map(|t| opt_str(t, "dueAt").and_then(parse_iso8601_ms)).collect();
        pub_dues.sort_unstable();
        let crit_risk = get_arr(&agg, "risks").into_iter().filter(|r| matches!(str_f(r, "status"), "open" | "mitigating") && i64_f(r, "probability").unwrap_or(0) * i64_f(r, "impact").unwrap_or(0) >= 12).count() as i64;
        let overdue = open.iter().filter(|t| opt_str(t, "dueAt").and_then(parse_iso8601_ms).is_some_and(|d| d < now)).count() as i64;
        let blocked = open.iter().filter(|t| matches!(str_f(t, "status"), "blocked" | "needs-input")).count() as i64;
        let unassigned = open.iter().filter(|t| str_vec(t, "assignmentIds").is_empty()).count() as i64;
        let review_cnt = open.iter().filter(|t| REVIEW_TASK_STATUSES.contains(&str_f(t, "status"))).count() as i64;
        let eps = get_arr(&agg, "episodes");
        let active_eps = eps.iter().filter(|e| !matches!(str_f(e, "state"), "published" | "cancelled")).count();
        let ready_buf = eps.iter().filter(|e| str_f(e, "state") == "publish-ready").count();
        let sch = derive_critical_path_schedule(&agg, now);
        let health = (100 - (crit_risk * 12).min(36) - (overdue * 6).min(30) - (blocked * 6).min(24) - (unassigned * 3).min(12) - (review_cnt * 2).min(10)).max(0);
        let next_rel = pub_dues.first().map(|&ms| format_iso8601_utc(ms.max(0) as u64));
        let sort_rel = pub_dues.first().copied().unwrap_or(i64::MAX);
        let title = str_f(&agg, "title").to_string();
        let item = json!({
            "projectId": agg["projectId"], "workId": agg["workId"], "title": agg["title"],
            "coverImageUrl": agg.get("coverImageUrl").cloned().unwrap_or(Value::Null),
            "collaborationModel": agg["collaborationModel"], "revision": agg["revision"], "updatedAt": agg["updatedAt"],
            "access": project_access_json(acc), "healthScore": health, "activeEpisodeCount": active_eps,
            "readyBufferCount": ready_buf, "criticalRiskCount": crit_risk, "overdueTaskCount": overdue,
            "blockedTaskCount": blocked, "unassignedTaskCount": unassigned,
            "reviewTaskCount": review_cnt, "reviewWaitingCount": review_cnt,
            "nextReleaseAt": next_rel, "forecastFinishAt": sch["projectFinishAt"],
            "scheduleConfidencePercent": sch["confidencePercent"],
        });
        (health, sort_rel, title, item)
    }).collect();
    projects.sort_by(|a, b| a.0.cmp(&b.0).then(a.1.cmp(&b.1)).then(a.2.cmp(&b.2)));
    let vals: Vec<Value> = projects.into_iter().map(|(_, _, _, v)| v).collect();
    Ok(no_store_json(200, &json!({ "projects": vals })))
}

// --- 3. GET /api/production/inbox ---
fn get_personal_inbox(
    state: &CoreState,
    ledger: &Mutex<ProductionCollaborationLedger>,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let actor = resolve_production_actor(state, ctx, "로그인이 필요해요.")?;
    let today = &format_iso8601_utc(now_ms())[..10];
    let aggs = with_ledger(state, ledger, true, |data| {
        Ok(data.projects.values().filter(|agg| resolve_work_access(state, str_f(agg, "workId"), &actor.id).is_some_and(|a| a.view)).cloned().collect::<Vec<_>>())
    })?;
    let buckets = ["dueToday", "inProgress", "review", "ready", "waitingInput", "blockingOthers"];
    let mut items_map: BTreeMap<(usize, i64, String, String), Value> = BTreeMap::new();
    let mut dedup: HashSet<String> = HashSet::new();
    for agg in &aggs {
        let pids: HashSet<String> = get_arr(agg, "parties").into_iter().filter(|p| opt_str(p, "accountUserId") == Some(&actor.id)).map(|p| str_f(&p, "id").into()).collect();
        let asgn_ids: Vec<String> = get_arr(agg, "assignments").into_iter().filter(|a| pids.contains(str_f(a, "partyId")) && str_f(a, "status") == "active").map(|a| str_f(&a, "id").into()).collect();
        let tasks = get_arr(agg, "tasks");
        let by_id: HashMap<&str, &Value> = tasks.iter().map(|t| (str_f(t, "id"), t)).collect();
        let incomplete_dep = |t: &Value| str_vec(t, "dependencyTaskIds").iter().any(|d| by_id.get(d.as_str()).is_none_or(|dep| !CLOSED_TASK_STATUSES.contains(&str_f(dep, "status"))));
        for aid in &asgn_ids {
            for t in &tasks {
                let (tid, st) = (str_f(t, "id"), str_f(t, "status"));
                let is_owner = str_vec(t, "assignmentIds").iter().any(|id| id == aid);
                let is_rev = str_vec(t, "reviewerAssignmentIds").iter().any(|id| id == aid);
                let closed = CLOSED_TASK_STATUSES.contains(&st);
                let flags = [
                    is_owner && !closed && opt_str(t, "dueAt").and_then(parse_iso8601_ms).is_some_and(|ms| format_iso8601_utc(ms.max(0) as u64).get(..10) == Some(today)),
                    is_owner && st == "in-progress",
                    is_rev && REVIEW_TASK_STATUSES.contains(&st),
                    is_owner && matches!(st, "ready" | "draft") && !incomplete_dep(t),
                    is_owner && (st == "needs-input" || incomplete_dep(t)),
                    is_owner && !closed && tasks.iter().any(|c| str_vec(c, "dependencyTaskIds").iter().any(|d| d == tid)),
                ];
                for (bidx, &matched) in flags.iter().enumerate() {
                    if !matched { continue; }
                    let bname = buckets[bidx];
                    let key = format!("{bname}:{}:{tid}", str_f(agg, "projectId"));
                    if !dedup.insert(key) { continue; }
                    let due_ms = opt_str(t, "dueAt").and_then(parse_iso8601_ms).unwrap_or(i64::MAX);
                    let ep_id = t.get("scope").and_then(episode_id_for_scope);
                    let est = t.pointer("/estimateHours/likely").cloned().unwrap_or(Value::Null);
                    items_map.insert((bidx, due_ms, str_f(t, "title").into(), format!("{}:{tid}", str_f(agg, "projectId"))), json!({
                        "bucket": bname, "projectId": agg["projectId"], "projectTitle": agg["title"],
                        "taskId": tid, "taskTitle": t["title"], "processKey": t["processKey"], "status": st,
                        "dueAt": t.get("dueAt").cloned().unwrap_or(Value::Null), "estimateHours": est, "episodeId": ep_id,
                    }));
                }
            }
        }
    }
    let items: Vec<Value> = items_map.into_values().collect();
    let mut counts = Map::new();
    for b in buckets {
        counts.insert(b.into(), json!(items.iter().filter(|i| str_f(i, "bucket") == b).count()));
    }
    Ok(no_store_json(200, &json!({ "items": items, "counts": counts })))
}

// --- 4 & 5. GET /api/production/projects/:projectId & /works/:workId/project ---
fn get_project(
    state: &CoreState, ledger: &Mutex<ProductionCollaborationLedger>, req: &HttpRequest, ctx: &RequestContext, raw_id: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = resolve_production_actor(state, ctx, "로그인이 필요해요.")?;
    let pid = require_identity(raw_id, "projectId")?;
    let agg = with_ledger(state, ledger, true, |data| {
        data.projects.get(&pid).cloned().ok_or_else(|| ApiError::not_found("제작 프로젝트를 찾을 수 없어요."))
    })?;
    let access = resolve_work_access(state, str_f(&agg, "workId"), &actor.id).filter(|a| a.view)
        .ok_or_else(|| ApiError::forbidden("이 제작 프로젝트를 볼 권한이 없어요."))?;
    Ok(conditional_gzip_json(req, 200, &json!({ "aggregate": agg, "access": project_access_json(access) })))
}

fn get_project_by_work(
    state: &CoreState, ledger: &Mutex<ProductionCollaborationLedger>, req: &HttpRequest, ctx: &RequestContext, raw_wid: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = resolve_production_actor(state, ctx, "로그인이 필요해요.")?;
    let wid = require_identity(raw_wid, "workId")?;
    let agg = with_ledger(state, ledger, true, |data| {
        let pid = data.project_by_work.get(&wid).ok_or_else(|| ApiError::not_found("제작 프로젝트를 찾을 수 없어요."))?;
        data.projects.get(pid).cloned().ok_or_else(|| ApiError::not_found("제작 프로젝트를 찾을 수 없어요."))
    })?;
    let access = resolve_work_access(state, &wid, &actor.id).filter(|a| a.view)
        .ok_or_else(|| ApiError::forbidden("이 제작 프로젝트를 볼 권한이 없어요."))?;
    Ok(conditional_gzip_json(req, 200, &json!({ "aggregate": agg, "access": project_access_json(access) })))
}

// --- 6 & 7. Public External Reviews ---
fn is_valid_review_token(tok: &str) -> bool {
    (32..=512).contains(&tok.len()) && tok.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'-'))
}

fn extract_external_review_token(req: &HttpRequest) -> Result<String, ApiError> {
    let not_found = || ApiError::not_found("유효한 외부 검수 링크를 찾을 수 없어요.");
    let auth_headers: Vec<&str> = req.headers.iter()
        .filter(|(k, _)| k.eq_ignore_ascii_case("authorization")).map(|(_, v)| v.as_str()).collect();
    if !auth_headers.is_empty() {
        // Authorization 헤더가 존재하면 형식이 잘못됐을 때 ?token= 폴백 없이 즉시 404
        if auth_headers.len() != 1 { return Err(not_found()); }
        let raw = auth_headers[0];
        let b = raw.as_bytes();
        if b.len() <= 6 || !raw[..6].eq_ignore_ascii_case("bearer") || !matches!(b[6], b' ' | b'\t') {
            return Err(not_found());
        }
        let mut idx = 7;
        while idx < b.len() && matches!(b[idx], b' ' | b'\t') { idx += 1; }
        let tok = raw[idx..].trim();
        return if is_valid_review_token(tok) { Ok(tok.to_string()) } else { Err(not_found()) };
    }
    let tok = req.query_first("token").map(str::trim).unwrap_or("");
    if is_valid_review_token(tok) { Ok(tok.to_string()) } else { Err(not_found()) }
}

fn require_external_review_access<'a>(agg: &'a Value, review_id: &str, token: &str, now: i64) -> Result<&'a Value, ApiError> {
    let not_found = || ApiError::not_found("유효한 외부 검수 링크를 찾을 수 없어요.");
    let list = agg.get("externalReviewAccesses").and_then(Value::as_array).ok_or_else(not_found)?;
    let link = find_by_id(list, review_id).ok_or_else(not_found)?;
    if str_f(link, "status") != "active" || !str_vec(link, "permissions").iter().any(|p| p == "view") {
        return Err(not_found());
    }
    if !parse_iso8601_ms(str_f(link, "expiresAt")).is_some_and(|exp| exp > now) { return Err(not_found()); }
    let digest = str_f(link, "tokenDigest");
    let raw_hex = sha256_hex(token.as_bytes());
    let prefixed = format!("sha256:{raw_hex}");
    let matched = if digest.starts_with("sha256:") {
        constant_time_eq(prefixed.as_bytes(), digest.as_bytes())
    } else {
        constant_time_eq(raw_hex.as_bytes(), digest.as_bytes())
    };
    if !matched { return Err(not_found()); }
    Ok(link)
}

fn external_review_projection(agg: &Value, link: &Value) -> Value {
    let can_dl = str_vec(link, "permissions").iter().any(|p| p == "download");
    let (subs, dels) = (get_arr(agg, "submissions"), get_arr(agg, "deliverables"));
    let projected: Vec<Value> = str_vec(link, "submissionIds").into_iter().filter_map(|sid| {
        let sub = find_by_id(&subs, &sid)?;
        let del = find_by_id(&dels, str_f(sub, "deliverableId")).map(|d| json!({
            "id": d["id"], "type": d["type"], "expectedFormat": d["expectedFormat"], "completionCriteria": d["completionCriteria"],
        }));
        let evs = sub.get("evidenceRefs").and_then(Value::as_array).cloned().unwrap_or_default();
        Some(json!({
            "id": sub["id"], "status": sub["status"], "submittedAt": sub["submittedAt"], "revisionRef": sub["revisionRef"],
            "evidenceRefs": if can_dl { Value::Array(evs.clone()) } else { json!([]) },
            "protectedEvidenceCount": if can_dl { 0 } else { evs.len() },
            "deliverable": del,
        }))
    }).collect();
    json!({
        "projectId": agg["projectId"], "projectTitle": agg["title"],
        "review": {
            "id": link["id"], "label": link["label"], "watermark": link["watermark"],
            "permissions": link["permissions"], "expiresAt": link["expiresAt"], "responses": link["responses"],
        },
        "submissions": projected,
    })
}

fn get_external_review(
    state: &CoreState, ledger: &Mutex<ProductionCollaborationLedger>, req: &HttpRequest, raw_pid: &str, raw_rid: &str,
) -> Result<HttpResponse, ApiError> {
    let pid = require_identity(raw_pid, "projectId")?;
    let rid = require_identity(raw_rid, "reviewId")?;
    let token = extract_external_review_token(req)?;
    let now = now_ms() as i64;
    let proj = with_ledger(state, ledger, true, |data| {
        let agg = data.projects.get(&pid).ok_or_else(|| ApiError::not_found("제작 프로젝트를 찾을 수 없어요."))?;
        let link = require_external_review_access(agg, &rid, &token, now)?;
        Ok(external_review_projection(agg, link))
    })?;
    Ok(no_store_json(200, &proj))
}

fn submit_external_review(
    state: &CoreState, ledger: &Mutex<ProductionCollaborationLedger>, req: &HttpRequest, raw_pid: &str, raw_rid: &str,
) -> Result<HttpResponse, ApiError> {
    let pid = require_identity(raw_pid, "projectId")?;
    let rid = require_identity(raw_rid, "reviewId")?;
    let body = parse_json_object(req)?;
    let response_id = require_uuid(body.get("responseId"), "responseId")?;
    let token = body.get("token").and_then(Value::as_str).map(str::trim).unwrap_or("");
    if !is_valid_review_token(token) { return Err(ApiError::bad_request("token 형식이 올바르지 않아요.")); }
    let reviewer_name = body.get("reviewerName").and_then(Value::as_str).map(str::trim).unwrap_or("");
    if reviewer_name.is_empty() || reviewer_name.chars().count() > 120 {
        return Err(ApiError::bad_request("reviewerName은 1~120자로 입력해야 해요."));
    }
    let decision = body.get("decision").and_then(Value::as_str).unwrap_or("");
    if !matches!(decision, "comment" | "approve" | "request-changes") {
        return Err(ApiError::bad_request("decision은 comment, approve, request-changes 중 하나여야 해요."));
    }
    let note = match body.get("note") {
        None | Some(Value::Null) => "",
        Some(Value::String(s)) => s.trim(),
        _ => return Err(ApiError::bad_request("note 형식이 올바르지 않아요.")),
    };
    if note.chars().count() > 4_000 { return Err(ApiError::bad_request("note는 4,000자 이내여야 해요.")); }
    if decision != "approve" && note.is_empty() {
        return Err(ApiError::bad_request("댓글 또는 수정 요청에는 내용을 입력해야 해요."));
    }
    let now_u = now_ms();
    let now_i = now_u as i64;
    let at = format_iso8601_utc(now_u);
    let proj = with_ledger(state, ledger, false, |data| {
        let current = data.projects.get(&pid).cloned().ok_or_else(|| ApiError::not_found("제작 프로젝트를 찾을 수 없어요."))?;
        let link = require_external_review_access(&current, &rid, token, now_i)?.clone();
        let perms = str_vec(&link, "permissions");
        let has = |p: &str| perms.iter().any(|x| x == p);
        if decision == "comment" && !has("comment") && !has("approve") {
            return Err(ApiError::forbidden("이 링크에는 댓글 권한이 없어요."));
        }
        if decision != "comment" && !has("approve") {
            return Err(ApiError::forbidden("이 링크에는 승인 결정 권한이 없어요."));
        }
        let responses = link.get("responses").and_then(Value::as_array).cloned().unwrap_or_default();
        if let Some(ex) = find_by_id(&responses, &response_id) {
            if str_f(ex, "reviewerName") != reviewer_name || str_f(ex, "decision") != decision || str_f(ex, "note") != note {
                return Err(conflict_msg("같은 외부 검수 응답 식별자가 다른 내용에 이미 사용됐어요."));
            }
            return Ok(external_review_projection(&current, &link));
        }
        if responses.len() >= MAX_EXTERNAL_REVIEW_RESPONSES {
            return Err(too_many_requests("외부 검수 응답 한도에 도달했어요."));
        }
        let recent_in_link = responses.iter().filter(|r| parse_iso8601_ms(str_f(r, "createdAt")).is_some_and(|ts| ts >= now_i - EXTERNAL_REVIEW_WINDOW_MS)).count();
        let hit_key = format!("{pid}:{rid}:{}", str_f(&link, "tokenDigest"));
        let hits = data.public_review_hits.entry(hit_key).or_default();
        hits.retain(|&ts| (ts as i64) >= now_i - EXTERNAL_REVIEW_WINDOW_MS);
        if recent_in_link >= MAX_EXTERNAL_REVIEW_PER_WINDOW || hits.len() >= MAX_EXTERNAL_REVIEW_PER_WINDOW {
            return Err(too_many_requests("짧은 시간에 너무 많은 검수 응답이 제출됐어요."));
        }
        hits.push(now_u);
        let mut next_resps = responses;
        next_resps.push(json!({ "id": &response_id, "reviewerName": reviewer_name, "decision": decision, "note": note, "createdAt": &at }));
        let mut updated_link = link;
        if let Some(o) = updated_link.as_object_mut() {
            o.insert("lastAccessedAt".into(), json!(&at));
            o.insert("responses".into(), Value::Array(next_resps));
        }
        let mut mutated = current.clone();
        set_arr(&mut mutated, "externalReviewAccesses", upsert_by_id(&get_arr(&current, "externalReviewAccesses"), updated_link.clone()));
        let cur_rev = i64_f(&current, "revision").unwrap_or(0);
        let before_dig = stable_production_fingerprint(&current);
        let after_dig = stable_production_fingerprint(&mutated);
        let agg = commit_production_aggregate(
            &current, cur_rev, None, "external-review-response", "external-review-access", &rid,
            Some(&before_dig), Some(&after_dig), &at, &random_uuid_v4(), mutated,
        )?;
        let out = external_review_projection(&agg, &updated_link);
        data.projects.insert(pid.clone(), agg);
        Ok(out)
    })?;
    Ok(no_store_json(201, &proj))
}

// --- 8. POST /api/production/projects/:projectId/commands ---
fn command_capability(cmd: &Value) -> &'static str {
    match str_f(cmd, "type") {
        "submit-task-output" => "edit",
        "record-review-decision" => "comment",
        "upsert-submission" => if matches!(cmd.pointer("/submission/status").and_then(Value::as_str), Some("in-review" | "changes-requested" | "approved")) { "comment" } else { "edit" },
        "transition-risk-response" => if opt_str(cmd, "toStatus") == Some("approved") { "manage" } else { "edit" },
        "apply-automation-execution" | "configure-workflow" | "configure-collaboration" | "upsert-review-policy"
        | "publish-scope-package" | "amend-scope-package" | "upsert-rights-interest" | "upsert-compensation-plan" => "manage",
        "upsert-operations-record" => {
            let kind = cmd.pointer("/record/kind").and_then(Value::as_str).unwrap_or("");
            if kind == "saved-view" && cmd.pointer("/record/value/shared").and_then(Value::as_bool) == Some(true)
                && cmd.pointer("/record/value/filters/board-kind").and_then(Value::as_str) == Some("workflow-board") {
                return "manage";
            }
            if matches!(kind, "resource-calendar" | "external-review-access" | "automation-rule" | "notification-policy") { "manage" } else { "edit" }
        }
        "upsert-commercial-record" => {
            let kind = cmd.pointer("/record/kind").and_then(Value::as_str).unwrap_or("");
            let st = cmd.pointer("/record/value/status").and_then(Value::as_str).unwrap_or("");
            match kind {
                "proposal" if matches!(st, "draft" | "submitted" | "clarification" | "withdrawn") => "comment",
                "delivery-revision" if matches!(st, "draft" | "submitted") => "comment",
                "invoice" if matches!(st, "draft" | "issued") => "comment",
                "dispute" if matches!(st, "open" | "response") => "comment",
                _ => "manage",
            }
        }
        _ => "edit",
    }
}

fn event_target(cmd: &Value) -> (String, String) {
    let t = str_f(cmd, "type");
    let p = |ptr: &str| cmd.pointer(ptr).and_then(Value::as_str).unwrap_or("").to_string();
    match t {
        "upsert-planning-record" => (format!("planning-{}", p("/record/kind")), p("/record/value/id")),
        "create-planning-snapshot" => ("planning-snapshot".into(), p("/snapshot/id")),
        "upsert-commercial-record" => (format!("commercial-{}", p("/record/kind")), p("/record/value/id")),
        "configure-workflow" => ("workflow".into(), p("/profile/id")),
        "instantiate-workflow" => ("workflow-instance".into(), p("/instanceId")),
        "transition-task-batch" => ("task-transition-batch".into(), cmd.pointer("/transitions/0/taskId").and_then(Value::as_str).unwrap_or("batch").into()),
        "configure-collaboration" => ("collaboration".into(), cmd.pointer("/charter/id").and_then(Value::as_str).unwrap_or("collaboration-graph").into()),
        "upsert-episode" => ("episode".into(), p("/episode/id")),
        "upsert-handoff" => ("handoff".into(), p("/handoff/id")),
        "upsert-clarification" => ("clarification".into(), p("/clarification/id")),
        "upsert-branch" => ("creative-branch".into(), p("/branch/id")),
        "upsert-merge-request" => ("merge-request".into(), p("/mergeRequest/id")),
        "upsert-deliverable" => ("deliverable".into(), p("/deliverable/id")),
        "upsert-submission" => ("submission".into(), p("/submission/id")),
        "resubmit-for-review" => ("submission".into(), p("/previousSubmissionId")),
        "submit-task-output" => ("submission".into(), p("/submissionId")),
        "upsert-studio-revision-link" => ("studio-revision-link".into(), p("/link/id")),
        "upsert-review-policy" => ("review-policy".into(), p("/policy/id")),
        "record-review-decision" => ("review-decision".into(), p("/decision/id")),
        "upsert-task" => ("task".into(), p("/task/id")),
        "upsert-task-batch" => ("task-batch".into(), cmd.pointer("/tasks/0/id").and_then(Value::as_str).unwrap_or("task-batch").into()),
        "upsert-episode-operations" => ("episode-operations".into(), p("/episodeId")),
        "upsert-operations-record" => (format!("operations-{}", p("/record/kind")), p("/record/value/id")),
        "apply-automation-execution" => ("automation-execution".into(), cmd.pointer("/evaluatedRules/0/id").or_else(|| cmd.pointer("/notifications/0/id")).or_else(|| cmd.pointer("/tasks/0/id")).and_then(Value::as_str).unwrap_or("automation-execution").into()),
        "apply-schedule-scenario" => ("schedule-scenario".into(), p("/baseline/id")),
        "upsert-change-request" => ("change-request".into(), p("/request/id")),
        "publish-scope-package" => ("scope-package".into(), p("/scopePackage/id")),
        "amend-scope-package" => ("scope-package-addendum".into(), p("/addendumId")),
        "upsert-contribution" => ("contribution".into(), p("/contribution/id")),
        "upsert-credit-manifest" => ("credit-manifest".into(), p("/manifest/id")),
        "upsert-rights-interest" => ("rights-interest".into(), p("/interest/id")),
        "upsert-compensation-plan" => ("compensation-plan".into(), p("/plan/id")),
        "upsert-risk" => ("risk".into(), p("/risk/id")),
        "transition-risk" => ("risk".into(), p("/riskId")),
        "upsert-risk-response" => ("risk-response".into(), p("/response/id")),
        "transition-risk-response" => ("risk-response".into(), p("/responseId")),
        "suppress-risk-signal" => ("risk-signal".into(), p("/signalId")),
        "update-risk-policy" => ("risk-policy".into(), p("/policy/id")),
        "evaluate-risks" => ("risk-evaluation".into(), "project-risks".into()),
        "rebaseline-task" => ("task-baseline".into(), p("/taskId")),
        "set-board-order" => ("board-order".into(), "board-order".into()),
        "set-project-cover" => ("project-cover".into(), "project-cover".into()),
        _ => (t.into(), "unknown".into()),
    }
}

fn dispatch_single(state: &CoreState, agg: &Value, cmd: &Value, actor_id: &str, at: &str) -> Result<CommandResult, ApiError> {
    if let Some(r) = handle_planning_collab_command(agg, cmd, actor_id)? { return Ok(r); }
    if let Some(r) = handle_workflow_review_command(state, agg, cmd, actor_id, at)? { return Ok(r); }
    if let Some(r) = handle_ops_governance_command(agg, cmd, actor_id, at)? { return Ok(r); }
    Err(ApiError::bad_request("지원하지 않는 제작 명령이에요."))
}

fn execute_command(
    state: &CoreState,
    ledger: &Mutex<ProductionCollaborationLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    raw_pid: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = resolve_production_actor(state, ctx, "로그인이 필요해요.")?;
    let pid = require_identity(raw_pid, "projectId")?;
    let body = parse_json_object(req)?;
    let exp_rev = body.get("expectedRevision").and_then(Value::as_i64)
        .filter(|&r| (0..=2_147_483_647).contains(&r))
        .ok_or_else(|| ApiError::bad_request("expectedRevision이 올바르지 않아요."))?;
    let mutation_id = require_uuid(body.get("mutationId"), "mutationId")?;
    let cmd = body.get("command").filter(|v| v.is_object()).cloned()
        .ok_or_else(|| ApiError::bad_request("command 객체가 필요해요."))?;
    let req_cap = command_capability(&cmd);
    let (target_type, target_id) = event_target(&cmd);
    let req_digest = stable_production_fingerprint(&Value::Object(body));
    let has_batch_cas = has_complete_task_batch_preconditions(&cmd);

    let resp = with_ledger(state, ledger, false, |data| {
        let current = data.projects.get(&pid).cloned().ok_or_else(|| ApiError::not_found("제작 프로젝트를 찾을 수 없어요."))?;
        let access: WorkAccess = resolve_work_access(state, str_f(&current, "workId"), &actor.id)
            .ok_or_else(|| ApiError::forbidden("이 제작 프로젝트를 변경할 권한이 없어요."))?;
        if !access.view || (req_cap == "comment" && !access.comment) || (req_cap == "edit" && !access.edit) {
            return Err(ApiError::forbidden("이 제작 프로젝트를 변경할 권한이 없어요."));
        }
        if req_cap == "manage" && !access.manage_members {
            return Err(ApiError::forbidden("프로젝트 운영 권한이 필요해요."));
        }
        let rkey = format!("{pid}:{}:{mutation_id}", actor.id);
        if let Some(rcpt) = data.project_receipts.get(&rkey) {
            if rcpt.request_digest != req_digest {
                return Err(conflict_msg("같은 명령 식별자가 다른 내용에 이미 사용됐어요."));
            }
            return Ok(rcpt.response.clone());
        }
        let cur_rev = i64_f(&current, "revision").unwrap_or(0);
        if cur_rev != exp_rev && (exp_rev > cur_rev || !has_batch_cas || !matches_task_batch_preconditions(&current, &cmd)) {
            return Err(conflict_extra("제작 프로젝트가 다른 사용자에 의해 변경됐어요.", "currentRevision", json!(cur_rev)));
        }
        if str_f(&cmd, "type") == "upsert-operations-record" && cmd.pointer("/record/kind").and_then(Value::as_str) == Some("saved-view") {
            if let Some(vid) = cmd.pointer("/record/value/id").and_then(Value::as_str) {
                let views = get_arr(&current, "savedViews");
                if find_by_id(&views, vid).is_some_and(|v| v.get("shared").and_then(Value::as_bool) == Some(true)
                    && v.pointer("/filters/board-kind").and_then(Value::as_str) == Some("workflow-board")) && !access.manage_members {
                    return Err(ApiError::forbidden("팀 보기는 관리자만 변경할 수 있어요."));
                }
            }
        }
        let at = format_iso8601_utc(now_ms());
        let before_dig = stable_production_fingerprint(&current);
        let mutation = if str_f(&cmd, "type") == "resubmit-for-review" {
            apply_resubmit_for_review(&current, &cmd, &actor.id, &at, access, |before, step| {
                let r = dispatch_single(state, before, step, &actor.id, &at)?;
                assert_task_and_workflow_safety(before, &r.aggregate, &at)?;
                Ok(r.aggregate)
            })?
        } else {
            let r = dispatch_single(state, &current, &cmd, &actor.id, &at)?;
            assert_task_and_workflow_safety(&current, &r.aggregate, &at)?;
            r
        };
        let (risk_agg, risk_derived) = evaluate_risk_aggregate(&mutation.aggregate, &at);
        let after_dig = stable_production_fingerprint(&risk_agg);
        let commit_exp = if has_batch_cas && exp_rev < cur_rev { cur_rev } else { exp_rev };
        let ap_id = actor_party_id(&current, &actor.id);
        let committed = commit_production_aggregate(
            &current, commit_exp, ap_id.as_deref(), str_f(&cmd, "type"), &target_type, &target_id,
            Some(&before_dig), Some(&after_dig), &at, &random_uuid_v4(), risk_agg,
        )?;
        let derived = if str_f(&cmd, "type") == "evaluate-risks" { Some(risk_derived) } else { mutation.derived };
        let response = match derived {
            Some(d) => json!({ "aggregate": committed, "derived": d }),
            None => json!({ "aggregate": committed }),
        };
        data.projects.insert(pid.clone(), committed);
        cap_receipt_map(&mut data.project_receipts);
        data.project_receipts.insert(rkey, IdempotencyReceipt {
            request_digest: req_digest, response: response.clone(), created_at: at,
        });
        Ok(response)
    })?;
    Ok(no_store_json(201, &resp))
}

// --- 작업 묶음 CAS 사전 조건 및 자동화 규칙 평가기 ---
pub(crate) fn has_complete_task_batch_preconditions(cmd: &Value) -> bool {
    if str_f(cmd, "type") != "upsert-task-batch" { return false; }
    let tasks = cmd.get("tasks").and_then(Value::as_array).map(Vec::as_slice).unwrap_or(&[]);
    if tasks.is_empty() { return false; }
    let expected = cmd.get("expectedTasks").and_then(Value::as_array).map(Vec::as_slice).unwrap_or(&[]);
    let absent = str_vec(cmd, "expectedAbsentTaskIds");
    let tids: HashSet<&str> = tasks.iter().map(|t| str_f(t, "id")).collect();
    let eids: HashSet<&str> = expected.iter().map(|t| str_f(t, "id")).collect();
    let aids: HashSet<&str> = absent.iter().map(String::as_str).collect();
    tids.len() == tasks.len() && eids.len() == expected.len() && aids.len() == absent.len()
        && eids.len() + aids.len() == tids.len()
        && eids.iter().all(|id| tids.contains(id) && !aids.contains(id))
        && aids.iter().all(|id| tids.contains(id))
}

pub(crate) fn matches_task_batch_preconditions(agg: &Value, cmd: &Value) -> bool {
    if !has_complete_task_batch_preconditions(cmd) { return false; }
    let pid = str_f(agg, "projectId");
    let tasks = cmd.get("tasks").and_then(Value::as_array).map(Vec::as_slice).unwrap_or(&[]);
    let expected = cmd.get("expectedTasks").and_then(Value::as_array).map(Vec::as_slice).unwrap_or(&[]);
    if tasks.iter().any(|t| str_f(t, "projectId") != pid) || expected.iter().any(|t| str_f(t, "projectId") != pid) { return false; }
    let cur = get_arr(agg, "tasks");
    let by_id: HashMap<&str, &Value> = cur.iter().map(|t| (str_f(t, "id"), t)).collect();
    expected.iter().all(|e| by_id.get(str_f(e, "id")).is_some_and(|c| stable_production_fingerprint(c) == stable_production_fingerprint(e)))
        && str_vec(cmd, "expectedAbsentTaskIds").iter().all(|id| !by_id.contains_key(id.as_str()))
}

pub(crate) fn evaluate_automation_rule(agg: &Value, rule: &Value, now_ms: i64) -> Vec<Value> {
    if !bool_f(rule, "enabled") { return Vec::new(); }
    let (rid, trig, conds) = (str_f(rule, "id"), str_f(rule, "trigger"), rule.get("conditions").and_then(Value::as_array).cloned().unwrap_or_default());
    let (tasks, eps, mut matches) = (get_arr(agg, "tasks"), get_arr(agg, "episodes"), Vec::new());
    let cmp = |s: Option<&str>, n: Option<f64>, c: &Value| match str_f(c, "operator") {
        "equals" => s.is_some_and(|x| c["value"].as_str() == Some(x)) || n.is_some_and(|x| c["value"].as_f64() == Some(x)),
        "not-equals" => !(s.is_some_and(|x| c["value"].as_str() == Some(x)) || n.is_some_and(|x| c["value"].as_f64() == Some(x))),
        "contains" => s.map(str::to_string).or_else(|| n.map(|x| x.to_string())).unwrap_or_default().contains(&c["value"].as_str().map(str::to_string).unwrap_or_else(|| c["value"].to_string())),
        "gte" => n.unwrap_or(0.0) >= c["value"].as_f64().unwrap_or(f64::INFINITY),
        "lte" => n.unwrap_or(0.0) <= c["value"].as_f64().unwrap_or(f64::NEG_INFINITY),
        _ => false,
    };
    if matches!(trig, "task-status-changed" | "due-soon" | "due-passed" | "review-opened" | "manual") {
        for t in &tasks {
            let dm = opt_str(t, "dueAt").and_then(parse_iso8601_ms);
            if (trig == "due-soon" && dm.is_none_or(|d| d < now_ms)) || (trig == "due-passed" && dm.is_none_or(|d| d >= now_ms)) || (trig == "review-opened" && !REVIEW_TASK_STATUSES.contains(&str_f(t, "status"))) { continue; }
            let dd = dm.map(|d| ((d - now_ms) as f64 / DAY_MS as f64).ceil()).unwrap_or(9999.0);
            let est = eps.iter().find(|e| str_f(e, "episodeId") == t.pointer("/scope/id").and_then(Value::as_str).unwrap_or("")).map(|e| str_f(e, "state")).unwrap_or("");
            let (mut expl, mut ok) = (Vec::new(), true);
            for c in &conds {
                let hit = match str_f(c, "field") { "task-status" => cmp(Some(str_f(t, "status")), None, c), "process-key" => cmp(Some(str_f(t, "processKey")), None, c), "days-to-due" => cmp(None, Some(dd), c), "episode-state" => cmp(Some(est), None, c), "load-percent" => cmp(None, Some(0.0), c), "release-status" => cmp(Some(""), None, c), _ => false };
                if !hit { ok = false; break; }
                expl.push(format!("{} {} {}", str_f(c, "field"), str_f(c, "operator"), c["value"].as_str().map(str::to_string).unwrap_or_else(|| c["value"].to_string())));
            }
            if ok { matches.push(json!({ "ruleId": rid, "sourceType": "task", "sourceId": str_f(t, "id"), "explanation": expl })); }
        }
    }
    if trig == "release-preflight-failed" {
        for p in get_arr(agg, "releasePlans") {
            let r = evaluate_release_readiness(agg, &p);
            if !bool_f(&r, "ready") {
                let mut ex = str_vec(&r, "blockers"); ex.extend(str_vec(&r, "missingCheckKeys"));
                matches.push(json!({ "ruleId": rid, "sourceType": "release", "sourceId": str_f(&p, "id"), "explanation": ex }));
            }
        }
    }
    if trig == "capacity-exceeded" {
        if let Some(mh) = f64_f(&derive_critical_path_schedule(agg, now_ms), "marginHours").filter(|&m| m < 0.0) {
            matches.push(json!({ "ruleId": rid, "sourceType": "project", "sourceId": str_f(agg, "projectId"), "explanation": [format!("예상 완료가 게시 목표보다 {}일 늦어요.", (mh.abs() / 24.0).ceil() as i64)] }));
        }
    }
    matches
}
