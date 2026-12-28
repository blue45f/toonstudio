//! 호환성 리포트(3) 및 검수 정책(3) 순수 Rust 원장 핸들러.

use std::collections::{BTreeMap, BTreeSet};
use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};

use super::{
    canonical_json_string, canonical_sha256, cap_map, err_code, idem_conflict, is_read_method,
    is_sha256_hex, is_studio_entity_id, new_id, no_store_json, now_iso, parse_json_object,
    require_entity_id, resolve_actor, with_ledger, ActorInfo, StudioProjectGraphLedger,
};
use crate::crypto::{parse_iso8601_ms, sha256_hex};
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::routes::CoreState;
use crate::security_middleware::{database_unavailable_503, ApiError, RequestContext};
use crate::storage_types::StorageError;

const VALID_FORMATS: [&str; 22] = [
    "psd", "psb", "png", "jpeg", "webp", "tiff", "clip", "cmc", "ora", "svg", "gltf", "glb", "vrm",
    "obj", "fbx", "usd", "usdz", "dae", "stl", "hdr", "exr", "unknown",
];
const VALID_OUTCOMES: [&str; 5] = ["preserved", "converted", "rasterized", "excluded", "unsupported"];
const VALID_IMPACTS: [&str; 4] = ["none", "minor", "major", "blocking"];
const MAX_POLICY_EVENTS: usize = 4_096;
const MAX_POLICY_RECEIPTS: usize = 4_096;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub(super) struct CompatibilityItemRecord {
    pub id: String, pub path: String, pub feature: String, pub outcome: String,
    pub impact: String, pub message: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub fallback: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub(super) struct CompatibilitySummary {
    pub total: usize, pub preserved: usize, pub converted: usize, pub rasterized: usize,
    pub excluded: usize, pub unsupported: usize, pub blocking: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub(super) struct CompatibilityReportRecord {
    pub id: String, pub project_id: String, pub owner_id: String, pub artifact_id: Option<String>,
    pub source_file_name: String, pub source_format: String, pub source_hash: String,
    pub source_size: u64, pub source_media_type: String, pub grade: String,
    pub summary: CompatibilitySummary, pub items: Vec<CompatibilityItemRecord>,
    pub requires_approval: bool, pub approved_by: Option<String>, pub approved_at: Option<String>,
    pub created_at: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct ReviewPolicyPin {
    pub review_id: String, pub artifact_id: String, pub revision_id: String, pub root_graph_hash: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct ReviewPolicyGroup {
    pub id: String, pub label: String, pub reviewer_ids: Vec<String>, pub required_approvals: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct ReviewPolicyDefinition { pub mode: String, pub groups: Vec<ReviewPolicyGroup> }

#[derive(Debug, Clone, Serialize, Deserialize)]
pub(super) struct ReviewPolicyEventRecord {
    pub id: String, pub policy_version: u32, pub state_version: u32, pub kind: String,
    pub actor_id: String, pub created_at: String, pub command: Value,
    pub group_id: Option<String>, pub decision: Option<String>, pub note: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub(super) struct ReviewPolicyState {
    pub pin: ReviewPolicyPin, pub owner_id: String, pub eligible_reviewer_ids: Vec<String>,
    pub policy_version: u32, pub state_version: u32, pub definition: Option<ReviewPolicyDefinition>,
    pub configured_by: Option<String>, pub configured_at: Option<String>,
    pub events: Vec<ReviewPolicyEventRecord>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub(super) struct ReviewPolicyReceipt { pub review_id: String, pub actor_id: String, pub command_hash: String }

pub(super) fn validate_ledger(l: &StudioProjectGraphLedger) -> bool {
    l.compatibility_reports.iter().all(|(id, r)| {
        id == &r.id && is_studio_entity_id(&r.id) && is_studio_entity_id(&r.project_id)
            && is_sha256_hex(&r.source_hash) && matches!(r.grade.as_str(), "A" | "B" | "C" | "D")
            && (r.approved_by.is_some() == r.approved_at.is_some())
    }) && l.review_policies.iter().all(|(rid, p)| {
        rid == &p.pin.review_id && is_studio_entity_id(&p.pin.review_id)
            && is_sha256_hex(&p.pin.root_graph_hash) && p.events.len() <= MAX_POLICY_EVENTS
    }) && l.review_policy_receipts.len() <= MAX_POLICY_RECEIPTS
}

pub(super) fn dispatch(
    state: &CoreState,
    ledger: &Mutex<StudioProjectGraphLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    sub_l: &[&str],
    sub_o: &[&str],
) -> Result<Option<HttpResponse>, ApiError> {
    match (&req.method, sub_l) {
        (m, ["projects", _, "compatibility-reports"]) if is_read_method(m) => list_reports(state, ledger, ctx, sub_o[1]).map(Some),
        (HttpMethod::Post, ["projects", _, "compatibility-reports"]) => create_report(state, ledger, req, ctx, sub_o[1]).map(Some),
        (HttpMethod::Post, ["compatibility-reports", _, "approve"]) => approve_report(state, ledger, ctx, sub_o[1]).map(Some),
        (m, ["reviews", _, "policy"]) if is_read_method(m) => get_policy(state, ledger, ctx, sub_o[1]).map(Some),
        (m, ["reviews", _, "policy", "history"]) if is_read_method(m) => get_policy_history(state, ledger, req, ctx, sub_o[1]).map(Some),
        (HttpMethod::Post, ["reviews", _, "policy", "commands"]) => apply_policy_command(state, ledger, req, ctx, sub_o[1]).map(Some),
        _ => Ok(None),
    }
}

fn check_project_access(
    state: &CoreState,
    ledger: &StudioProjectGraphLedger,
    actor: &ActorInfo,
    pid: &str,
    op: &str,
) -> Result<Option<String>, ApiError> {
    let deny = || ApiError::new(403, json!({
        "statusCode": 403, "error": "Forbidden", "code": format!("studio_{op}_forbidden"),
        "operation": op, "message": "이 프로젝트에 접근할 권한이 없어요.",
    }));
    match state.storage.get_project_graph(&actor.id, pid) {
        Ok(v) => return Ok(Some(v.get("ownerUserId").and_then(Value::as_str).unwrap_or(&actor.id).into())),
        Err(StorageError::Forbidden(_)) => return if actor.is_admin { Ok(Some(actor.id.clone())) } else { Err(deny()) },
        Err(StorageError::NotFound(_)) => {}
        Err(_) => return Err(database_unavailable_503("studio_project_graph")),
    }
    if let Some(owner) = ledger.project_owners.get(pid) {
        return if owner == &actor.id || actor.is_admin { Ok(Some(owner.clone())) } else { Err(deny()) };
    }
    Ok(None)
}

fn report_dto(r: &CompatibilityReportRecord) -> Value {
    let mut m = Map::new();
    m.insert("id".into(), json!(r.id));
    if let Some(ref aid) = r.artifact_id { m.insert("artifactId".into(), json!(aid)); }
    m.insert("source".into(), json!({
        "sourceFileName": r.source_file_name, "sourceFormat": r.source_format,
        "sourceHash": r.source_hash, "sourceSize": r.source_size,
        "sourceBlob": {
            "id": format!("source-{}", &r.source_hash[..32.min(r.source_hash.len())]),
            "sha256": r.source_hash, "size": r.source_size,
            "mediaType": r.source_media_type, "role": "source",
        },
        "immutable": true, "importedAt": r.created_at,
    }));
    m.insert("grade".into(), json!(r.grade));
    m.insert("summary".into(), serde_json::to_value(&r.summary).unwrap_or_default());
    m.insert("items".into(), serde_json::to_value(&r.items).unwrap_or_default());
    m.insert("requiresApproval".into(), json!(r.requires_approval));
    if let (Some(ref by), Some(ref at)) = (&r.approved_by, &r.approved_at) {
        m.insert("approvedBy".into(), json!(by));
        m.insert("approvedAt".into(), json!(at));
    }
    m.insert("createdAt".into(), json!(r.created_at));
    Value::Object(m)
}

pub(super) fn summarize_and_grade(items: &[CompatibilityItemRecord]) -> (CompatibilitySummary, String) {
    let mut s = CompatibilitySummary { total: items.len(), preserved: 0, converted: 0, rasterized: 0, excluded: 0, unsupported: 0, blocking: 0 };
    let (mut d, mut c, mut b) = (false, false, false);
    for it in items {
        match it.outcome.as_str() {
            "preserved" => s.preserved += 1,
            "converted" => { s.converted += 1; b = true; }
            "rasterized" => { s.rasterized += 1; c = true; }
            "excluded" => { s.excluded += 1; d = true; }
            "unsupported" => { s.unsupported += 1; d = true; }
            _ => {}
        }
        match it.impact.as_str() {
            "blocking" => { s.blocking += 1; d = true; }
            "major" => c = true,
            "minor" => b = true,
            _ => {}
        }
    }
    (s, if d { "D" } else if c { "C" } else if b { "B" } else { "A" }.into())
}

pub(super) fn parse_report_items(raw: Option<&Value>) -> Result<Vec<CompatibilityItemRecord>, ApiError> {
    let arr = raw.and_then(Value::as_array).filter(|a| a.len() <= 10_000)
        .ok_or_else(|| ApiError::bad_request("items 배열이 올바르지 않아요."))?;
    let mut out = Vec::with_capacity(arr.len());
    for entry in arr {
        let o = entry.as_object().ok_or_else(|| ApiError::bad_request("items 원소는 객체여야 해요."))?;
        let id = require_entity_id(o.get("id").and_then(Value::as_str).unwrap_or(""), "item.id")?;
        let path = o.get("path").and_then(Value::as_str).map(str::trim).unwrap_or("");
        let feat = o.get("feature").and_then(Value::as_str).map(str::trim).unwrap_or("");
        let outcome = o.get("outcome").and_then(Value::as_str).unwrap_or("");
        let impact = o.get("impact").and_then(Value::as_str).unwrap_or("");
        let msg = o.get("message").and_then(Value::as_str).map(str::trim).unwrap_or("");
        if path.is_empty() || path.chars().count() > 2_048 || feat.is_empty() || feat.chars().count() > 240
            || !VALID_OUTCOMES.contains(&outcome) || !VALID_IMPACTS.contains(&impact)
            || msg.is_empty() || msg.chars().count() > 8_192
        {
            return Err(ApiError::bad_request("호환성 리포트 항목 형식이 올바르지 않아요."));
        }
        let fallback = match o.get("fallback") {
            None | Some(Value::Null) => None,
            Some(Value::String(s)) if !s.trim().is_empty() && s.trim().chars().count() <= 8_192 => Some(s.trim().into()),
            _ => return Err(ApiError::bad_request("fallback 형식이 올바르지 않아요.")),
        };
        out.push(CompatibilityItemRecord { id: id.into(), path: path.into(), feature: feat.into(), outcome: outcome.into(), impact: impact.into(), message: msg.into(), fallback });
    }
    Ok(out)
}

fn list_reports(state: &CoreState, ledger: &Mutex<StudioProjectGraphLedger>, ctx: &RequestContext, raw_pid: &str) -> Result<HttpResponse, ApiError> {
    let actor = resolve_actor(state, ctx)?;
    let pid = require_entity_id(raw_pid, "projectId")?;
    let list = with_ledger(state, ledger, true, |data| {
        if check_project_access(state, data, &actor, pid, "view")?.is_none() {
            return Err(ApiError::new(404, json!({ "statusCode": 404, "error": "Not Found", "code": "studio_project_not_found", "target": "project", "message": "프로젝트를 찾을 수 없어요." })));
        }
        let mut rows: Vec<_> = data.compatibility_reports.values().filter(|r| r.project_id == pid).collect();
        rows.sort_by(|a, b| b.created_at.cmp(&a.created_at).then_with(|| a.id.cmp(&b.id)));
        Ok(rows.into_iter().map(report_dto).collect::<Vec<_>>())
    })?;
    Ok(no_store_json(200, &Value::Array(list)))
}

fn create_report(state: &CoreState, ledger: &Mutex<StudioProjectGraphLedger>, req: &HttpRequest, ctx: &RequestContext, raw_pid: &str) -> Result<HttpResponse, ApiError> {
    let actor = resolve_actor(state, ctx)?;
    let pid = require_entity_id(raw_pid, "projectId")?;
    let body = parse_json_object(req)?;
    let id = match body.get("id") {
        None => new_id("compat"),
        Some(v) => require_entity_id(v.as_str().unwrap_or(""), "id")?.into(),
    };
    let artifact_id = match body.get("artifactId") {
        None | Some(Value::Null) => None,
        Some(v) => Some(require_entity_id(v.as_str().unwrap_or(""), "artifactId")?.into()),
    };
    let src = body.get("source").and_then(Value::as_object).ok_or_else(|| ApiError::bad_request("source 객체가 필요해요."))?;
    let file_name = src.get("fileName").or_else(|| src.get("sourceFileName")).and_then(Value::as_str)
        .map(str::trim).filter(|s| !s.is_empty() && s.chars().count() <= 1_024)
        .ok_or_else(|| ApiError::bad_request("source.fileName이 필요해요."))?.to_string();
    let format = src.get("format").or_else(|| src.get("sourceFormat")).and_then(Value::as_str)
        .filter(|s| VALID_FORMATS.contains(s)).ok_or_else(|| ApiError::bad_request("source.format 오류"))?.to_string();
    let hash_raw = src.get("hash").or_else(|| src.get("sourceHash")).and_then(Value::as_str)
        .map(|s| s.trim().to_ascii_lowercase()).filter(|s| is_sha256_hex(s))
        .ok_or_else(|| ApiError::bad_request("source.hash는 64자리 SHA-256이어야 해요."))?;
    let size = src.get("size").or_else(|| src.get("sourceSize")).and_then(Value::as_u64)
        .ok_or_else(|| ApiError::bad_request("source.size 오류"))?;
    let media_type = src.get("mediaType").and_then(Value::as_str).map(str::trim)
        .filter(|s| !s.is_empty() && s.chars().count() <= 160).unwrap_or("application/octet-stream").to_string();
    let items = parse_report_items(body.get("items"))?;
    let created_at = match body.get("createdAt") {
        None => now_iso(),
        Some(v) => v.as_str().filter(|s| parse_iso8601_ms(s).is_some()).ok_or_else(|| ApiError::bad_request("createdAt 오류"))?.into(),
    };
    let (summary, grade) = summarize_and_grade(&items);
    let req_app = grade != "A";
    let dto = with_ledger(state, ledger, false, |data| {
        let owner = match check_project_access(state, data, &actor, pid, "edit")? {
            Some(o) => o,
            None => { data.project_owners.insert(pid.into(), actor.id.clone()); actor.id.clone() }
        };
        if let Some(ex) = data.compatibility_reports.get(&id) {
            let same = canonical_json_string(&serde_json::to_value(&ex.items).unwrap_or_default())
                == canonical_json_string(&serde_json::to_value(&items).unwrap_or_default());
            if ex.project_id != pid || ex.artifact_id != artifact_id || ex.source_hash != hash_raw || !same { return Err(idem_conflict()); }
            return Ok(report_dto(ex));
        }
        let rec = CompatibilityReportRecord {
            id: id.clone(), project_id: pid.into(), owner_id: owner, artifact_id,
            source_file_name: file_name, source_format: format, source_hash: hash_raw,
            source_size: size, source_media_type: media_type, grade, summary, items,
            requires_approval: req_app, approved_by: None, approved_at: None, created_at,
        };
        let out = report_dto(&rec);
        data.compatibility_reports.insert(id, rec);
        Ok(out)
    })?;
    Ok(no_store_json(201, &dto))
}

fn approve_report(state: &CoreState, ledger: &Mutex<StudioProjectGraphLedger>, ctx: &RequestContext, raw_rid: &str) -> Result<HttpResponse, ApiError> {
    let actor = resolve_actor(state, ctx)?;
    let rid = require_entity_id(raw_rid, "reportId")?;
    let dto = with_ledger(state, ledger, false, |data| {
        let Some((pid, owner_match)) = data.compatibility_reports.get(rid).map(|r| (r.project_id.clone(), r.owner_id == actor.id)) else {
            return Err(ApiError::new(404, json!({ "statusCode": 404, "error": "Not Found", "code": "studio_report_not_found", "target": "report", "message": "호환성 리포트를 찾을 수 없어요." })));
        };
        if check_project_access(state, data, &actor, &pid, "edit")?.is_none() && !owner_match && !actor.is_admin {
            return Err(err_code(403, "studio_edit_forbidden", "이 리포트를 승인할 권한이 없어요."));
        }
        let rec = data.compatibility_reports.get_mut(rid).unwrap();
        if rec.requires_approval && rec.approved_by.is_none() {
            rec.approved_by = Some(actor.id.clone());
            rec.approved_at = Some(now_iso());
        }
        Ok(json!({ "id": rec.id, "approvedBy": rec.approved_by, "approvedAt": rec.approved_at }))
    })?;
    Ok(no_store_json(200, &dto))
}

fn policy_err(status: u16, code: &str) -> ApiError {
    err_code(status, &format!("studio_review_policy_{code}"), "현재 검수본, 정책 버전, 필수 검토와 접근 권한을 다시 확인해 주세요.")
}

struct ReviewAccessCtx { pin: ReviewPolicyPin, status: String, can_configure: bool, eligible: Vec<String>, from_storage: bool }

fn load_review_access(state: &CoreState, ledger: &StudioProjectGraphLedger, actor: &ActorInfo, rid: &str) -> Result<Option<ReviewAccessCtx>, ApiError> {
    match state.storage.get_review(&actor.id, rid) {
        Ok(rev) => {
            let aid = rev.get("artifactId").and_then(Value::as_str).unwrap_or("artifact").to_string();
            let rev_id = rev.get("revisionId").and_then(Value::as_str).unwrap_or("rev").to_string();
            let status = rev.get("status").and_then(Value::as_str).unwrap_or("open").to_string();
            let req_by = rev.get("requestedBy").and_then(Value::as_str).unwrap_or("");
            let mut revs: Vec<String> = rev.get("reviewerIds").and_then(Value::as_array)
                .map(|a| a.iter().filter_map(Value::as_str).map(str::to_string).collect()).unwrap_or_default();
            revs.sort();
            revs.dedup();
            if revs.len() > 64 { return Err(policy_err(409, "capacity")); }
            let storage_revs = state.storage.list_revisions(&actor.id, &aid);
            let is_owner = storage_revs.is_ok();
            let hash = storage_revs.ok().and_then(|l| l.into_iter().find(|r| r.id == rev_id).map(|r| r.root_graph_hash))
                .or_else(|| ledger.review_policies.get(rid).map(|p| p.pin.root_graph_hash.clone()))
                .unwrap_or_else(|| sha256_hex(format!("{rid}:{rev_id}").as_bytes()));
            return Ok(Some(ReviewAccessCtx {
                pin: ReviewPolicyPin { review_id: rid.into(), artifact_id: aid, revision_id: rev_id, root_graph_hash: hash },
                status, can_configure: is_owner || req_by == actor.id || actor.is_admin, eligible: revs, from_storage: true,
            }));
        }
        Err(StorageError::Forbidden(_)) => return Err(policy_err(403, "forbidden")),
        Err(StorageError::NotFound(_)) => {}
        Err(_) => return Err(database_unavailable_503("studio_project_graph")),
    }
    if let Some(p) = ledger.review_policies.get(rid) {
        if p.owner_id != actor.id && !actor.is_admin && !p.eligible_reviewer_ids.contains(&actor.id) {
            return Err(policy_err(403, "forbidden"));
        }
        return Ok(Some(ReviewAccessCtx {
            pin: p.pin.clone(), status: "open".into(), can_configure: p.owner_id == actor.id || actor.is_admin,
            eligible: p.eligible_reviewer_ids.clone(), from_storage: false,
        }));
    }
    Ok(None)
}

fn evaluate_policy_json(p: &ReviewPolicyState, active_ids: &[String]) -> Option<Value> {
    let def = p.definition.as_ref()?;
    let active: BTreeSet<&str> = active_ids.iter().map(String::as_str).collect();
    let mut latest: BTreeMap<(&str, &str), &ReviewPolicyEventRecord> = BTreeMap::new();
    for ev in p.events.iter().filter(|e| e.kind == "vote" && e.policy_version == p.policy_version) {
        if let Some(ref gid) = ev.group_id {
            let k = (gid.as_str(), ev.actor_id.as_str());
            if latest.get(&k).is_none_or(|prev| prev.state_version < ev.state_version) { latest.insert(k, ev); }
        }
    }
    let votes: Vec<Value> = latest.values().map(|e| json!({
        "groupId": e.group_id.as_deref().unwrap_or(""), "actorId": e.actor_id,
        "decision": e.decision.as_deref().unwrap_or("approve"), "note": e.note,
        "stateVersion": e.state_version, "decidedAt": e.created_at, "accessCurrent": active.contains(e.actor_id.as_str()),
    })).collect();
    let (mut dep_ok, mut dep_ver, mut all_sat) = (true, 0_u32, !def.groups.is_empty());
    let mut groups_out = Vec::with_capacity(def.groups.len());
    for g in &def.groups {
        let elig: Vec<&str> = g.reviewer_ids.iter().map(String::as_str).filter(|id| active.contains(id)).collect();
        let cands: Vec<_> = latest.values().copied()
            .filter(|e| e.group_id.as_deref() == Some(g.id.as_str()) && g.reviewer_ids.contains(&e.actor_id)).collect();
        let ready = def.mode == "parallel" || dep_ok;
        let (mut approves, mut chg_req, mut stale) = (0_usize, Vec::new(), Vec::new());
        for ev in &cands {
            if active.contains(ev.actor_id.as_str()) && (def.mode == "parallel" || ev.state_version > dep_ver) {
                if ev.decision.as_deref() == Some("approve") { approves += 1; } else { chg_req.push(ev.actor_id.clone()); }
            } else { stale.push(ev.actor_id.clone()); }
        }
        let sat = ready && approves >= g.required_approvals && chg_req.is_empty();
        dep_ok &= sat;
        all_sat &= sat;
        for ev in &cands { dep_ver = dep_ver.max(ev.state_version); }
        groups_out.push(json!({
            "id": g.id, "ready": ready, "satisfied": sat, "approvalCount": approves,
            "requiredApprovals": g.required_approvals, "eligibleIds": elig,
            "changeRequestedBy": chg_req, "staleVoterIds": stale,
        }));
    }
    Some(json!({
        "pin": p.pin, "policyVersion": p.policy_version, "stateVersion": p.state_version,
        "definition": def, "configuredBy": p.configured_by.as_deref().unwrap_or(&p.owner_id),
        "configuredAt": p.configured_at.as_deref().unwrap_or(""), "votes": votes, "groups": groups_out, "satisfied": all_sat,
    }))
}

fn parse_pin(raw: Option<&Value>) -> Result<ReviewPolicyPin, ApiError> {
    let o = raw.and_then(Value::as_object).ok_or_else(|| ApiError::bad_request("pin 객체가 필요해요."))?;
    let hash = o.get("rootGraphHash").and_then(Value::as_str).map(|s| s.trim().to_ascii_lowercase())
        .filter(|s| is_sha256_hex(s)).ok_or_else(|| ApiError::bad_request("pin.rootGraphHash 오류"))?;
    Ok(ReviewPolicyPin {
        review_id: require_entity_id(o.get("reviewId").and_then(Value::as_str).unwrap_or(""), "pin.reviewId")?.into(),
        artifact_id: require_entity_id(o.get("artifactId").and_then(Value::as_str).unwrap_or(""), "pin.artifactId")?.into(),
        revision_id: require_entity_id(o.get("revisionId").and_then(Value::as_str).unwrap_or(""), "pin.revisionId")?.into(),
        root_graph_hash: hash,
    })
}

fn parse_definition(raw: Option<&Value>) -> Result<ReviewPolicyDefinition, ApiError> {
    let o = raw.and_then(Value::as_object).ok_or_else(|| ApiError::bad_request("definition 객체가 필요해요."))?;
    let mode = o.get("mode").and_then(Value::as_str).filter(|m| matches!(*m, "parallel" | "sequential"))
        .ok_or_else(|| ApiError::bad_request("definition.mode 오류"))?;
    let arr = o.get("groups").and_then(Value::as_array).filter(|a| !a.is_empty() && a.len() <= 8)
        .ok_or_else(|| ApiError::bad_request("definition.groups는 1~8개여야 해요."))?;
    let (mut seen_g, mut groups) = (BTreeSet::new(), Vec::with_capacity(arr.len()));
    for g in arr {
        let go = g.as_object().ok_or_else(|| ApiError::bad_request("group 객체 오류"))?;
        let gid = require_entity_id(go.get("id").and_then(Value::as_str).unwrap_or(""), "group.id")?;
        if !seen_g.insert(gid.to_string()) { return Err(ApiError::bad_request("중복된 검수 그룹 ID예요.")); }
        let label = go.get("label").and_then(Value::as_str).map(str::trim).filter(|s| !s.is_empty() && s.chars().count() <= 100)
            .ok_or_else(|| ApiError::bad_request("group.label 오류"))?;
        let r_arr = go.get("reviewerIds").and_then(Value::as_array).filter(|a| !a.is_empty() && a.len() <= 64)
            .ok_or_else(|| ApiError::bad_request("group.reviewerIds 오류"))?;
        let (mut seen_r, mut rids) = (BTreeSet::new(), Vec::with_capacity(r_arr.len()));
        for rv in r_arr {
            let rid = require_entity_id(rv.as_str().unwrap_or(""), "reviewerId")?;
            if !seen_r.insert(rid.to_string()) { return Err(ApiError::bad_request("중복된 검토자 ID예요.")); }
            rids.push(rid.into());
        }
        let req_app = go.get("requiredApprovals").and_then(Value::as_u64)
            .filter(|&n| n >= 1 && (n as usize) <= rids.len()).ok_or_else(|| ApiError::bad_request("requiredApprovals 오류"))? as usize;
        groups.push(ReviewPolicyGroup { id: gid.into(), label: label.into(), reviewer_ids: rids, required_approvals: req_app });
    }
    Ok(ReviewPolicyDefinition { mode: mode.into(), groups })
}

fn get_policy(state: &CoreState, ledger: &Mutex<StudioProjectGraphLedger>, ctx: &RequestContext, raw_rid: &str) -> Result<HttpResponse, ApiError> {
    let actor = resolve_actor(state, ctx)?;
    let rid = require_entity_id(raw_rid, "reviewId")?;
    let out = with_ledger(state, ledger, true, |data| {
        let Some(acc) = load_review_access(state, data, &actor, rid)? else { return Err(policy_err(404, "not-found")); };
        let pol = data.review_policies.get(rid).and_then(|p| evaluate_policy_json(p, &acc.eligible));
        Ok(json!({ "policy": pol, "canConfigure": acc.can_configure, "eligibleReviewerIds": acc.eligible, "actorId": actor.id }))
    })?;
    Ok(no_store_json(200, &out))
}

fn get_policy_history(state: &CoreState, ledger: &Mutex<StudioProjectGraphLedger>, req: &HttpRequest, ctx: &RequestContext, raw_rid: &str) -> Result<HttpResponse, ApiError> {
    let actor = resolve_actor(state, ctx)?;
    let rid = require_entity_id(raw_rid, "reviewId")?;
    let before = match req.query_first("beforeStateVersion") {
        None => None,
        Some(raw) => Some(raw.parse::<u32>().ok().filter(|&v| v >= 1 && v <= i32::MAX as u32)
            .ok_or_else(|| ApiError::bad_request("beforeStateVersion 오류"))?),
    };
    let out = with_ledger(state, ledger, true, |data| {
        let Some(acc) = load_review_access(state, data, &actor, rid)? else { return Err(policy_err(404, "not-found")); };
        let mut evs: Vec<_> = data.review_policies.get(rid)
            .map(|p| p.events.iter().filter(|e| before.is_none_or(|b| e.state_version < b)).collect()).unwrap_or_default();
        evs.sort_by_key(|a| std::cmp::Reverse(a.state_version));
        let next = if evs.len() > 25 { evs.get(24).map(|e| e.state_version) } else { None };
        let page: Vec<Value> = evs.iter().take(25).map(|e| json!({
            "id": e.id, "policyVersion": e.policy_version, "stateVersion": e.state_version,
            "actorId": e.actor_id, "createdAt": e.created_at, "command": e.command,
        })).collect();
        Ok(json!({ "pin": acc.pin, "actorId": actor.id, "entries": page, "nextBeforeStateVersion": next }))
    })?;
    Ok(no_store_json(200, &out))
}

fn apply_policy_command(state: &CoreState, ledger: &Mutex<StudioProjectGraphLedger>, req: &HttpRequest, ctx: &RequestContext, raw_rid: &str) -> Result<HttpResponse, ApiError> {
    let actor = resolve_actor(state, ctx)?;
    let rid = require_entity_id(raw_rid, "reviewId")?;
    let body = parse_json_object(req)?;
    let cmd_id = require_entity_id(body.get("id").and_then(Value::as_str).unwrap_or(""), "id")?.to_string();
    let pin = parse_pin(body.get("pin"))?;
    let exp_pv = body.get("expectedPolicyVersion").and_then(Value::as_u64).filter(|&v| v <= i32::MAX as u64).ok_or_else(|| ApiError::bad_request("expectedPolicyVersion 오류"))? as u32;
    let exp_sv = body.get("expectedStateVersion").and_then(Value::as_u64).filter(|&v| v <= i32::MAX as u64).ok_or_else(|| ApiError::bad_request("expectedStateVersion 오류"))? as u32;
    let is_cfg = match body.get("type").and_then(Value::as_str) {
        Some("configure") => true,
        Some("vote") => false,
        _ => return Err(ApiError::bad_request("type은 configure 또는 vote여야 해요.")),
    };
    let (mut parsed_def, mut vote_data) = (None, None);
    if is_cfg {
        let _ = body.get("reason").and_then(Value::as_str).map(str::trim).filter(|s| !s.is_empty() && s.chars().count() <= 2_000)
            .ok_or_else(|| ApiError::bad_request("reason은 1~2000자여야 해요."))?;
        parsed_def = Some(parse_definition(body.get("definition"))?);
    } else {
        let gid = require_entity_id(body.get("groupId").and_then(Value::as_str).unwrap_or(""), "groupId")?;
        let dec = body.get("decision").and_then(Value::as_str).filter(|d| matches!(*d, "approve" | "request-changes"))
            .ok_or_else(|| ApiError::bad_request("decision 오류"))?;
        let note = body.get("note").and_then(Value::as_str).map(str::trim).filter(|s| s.chars().count() <= 2_000)
            .ok_or_else(|| ApiError::bad_request("note 오류"))?;
        if dec == "request-changes" && note.is_empty() { return Err(ApiError::bad_request("변경 요청 시 note가 필요해요.")); }
        vote_data = Some((gid.to_string(), dec.to_string(), note.to_string()));
    }
    let raw_cmd = Value::Object(body);
    let cmd_hash = canonical_sha256(&raw_cmd);
    let rcpt_key = format!("{rid}\0{}\0{cmd_id}", actor.id);

    let out = with_ledger(state, ledger, false, |data| {
        let acc_opt = load_review_access(state, data, &actor, rid)?;
        if let Some(rcpt) = data.review_policy_receipts.get(&rcpt_key) {
            if rcpt.review_id != rid || rcpt.actor_id != actor.id || rcpt.command_hash != cmd_hash { return Err(policy_err(409, "conflict")); }
            let Some(acc) = acc_opt else { return Err(policy_err(404, "not-found")); };
            let pol = data.review_policies.get(rid).and_then(|p| evaluate_policy_json(p, &acc.eligible));
            return Ok(json!({ "policy": pol, "canConfigure": acc.can_configure, "eligibleReviewerIds": acc.eligible, "actorId": actor.id, "replayed": true }));
        }
        let acc = match acc_opt {
            Some(a) => a,
            None if is_cfg => {
                if pin.review_id != rid { return Err(policy_err(409, "conflict")); }
                let elig: BTreeSet<String> = parsed_def.iter().flat_map(|d| d.groups.iter()).flat_map(|g| g.reviewer_ids.iter().cloned()).collect();
                ReviewAccessCtx { pin: pin.clone(), status: "open".into(), can_configure: true, eligible: elig.into_iter().collect(), from_storage: false }
            }
            None => return Err(policy_err(404, "not-found")),
        };
        if acc.pin != pin { return Err(policy_err(409, "conflict")); }
        if !matches!(acc.status.as_str(), "open" | "changes-requested") { return Err(policy_err(409, "closed")); }
        let (cur_pv, cur_sv, ev_len) = data.review_policies.get(rid).map(|p| (p.policy_version, p.state_version, p.events.len())).unwrap_or((0, 0, 0));
        if cur_pv != exp_pv || cur_sv != exp_sv { return Err(policy_err(409, "conflict")); }
        if ev_len >= MAX_POLICY_EVENTS { return Err(policy_err(409, "capacity")); }
        let (next_sv, next_pv, now) = (cur_sv + 1, cur_pv + u32::from(is_cfg), now_iso());
        if is_cfg {
            if !acc.can_configure { return Err(policy_err(403, "forbidden")); }
            let def = parsed_def.ok_or_else(|| policy_err(400, "invalid"))?;
            if acc.from_storage && def.groups.iter().any(|g| g.reviewer_ids.iter().any(|r| !acc.eligible.contains(r))) {
                return Err(policy_err(400, "invalid"));
            }
            let elig: Vec<String> = if acc.from_storage { acc.eligible.clone() } else {
                let mut set: BTreeSet<String> = acc.eligible.into_iter().collect();
                for g in &def.groups { set.extend(g.reviewer_ids.iter().cloned()); }
                set.into_iter().collect()
            };
            let entry = data.review_policies.entry(rid.into()).or_insert_with(|| ReviewPolicyState {
                pin: acc.pin.clone(), owner_id: actor.id.clone(), eligible_reviewer_ids: elig.clone(),
                policy_version: 0, state_version: 0, definition: None, configured_by: None, configured_at: None, events: Vec::new(),
            });
            entry.eligible_reviewer_ids = elig.clone();
            entry.policy_version = next_pv;
            entry.state_version = next_sv;
            entry.definition = Some(def);
            entry.configured_by = Some(actor.id.clone());
            entry.configured_at = Some(now.clone());
            entry.events.push(ReviewPolicyEventRecord {
                id: cmd_id.clone(), policy_version: next_pv, state_version: next_sv, kind: "configure".into(),
                actor_id: actor.id.clone(), created_at: now, command: raw_cmd, group_id: None, decision: None, note: String::new(),
            });
            cap_map(&mut data.review_policy_receipts, MAX_POLICY_RECEIPTS);
            data.review_policy_receipts.insert(rcpt_key, ReviewPolicyReceipt { review_id: rid.into(), actor_id: actor.id.clone(), command_hash: cmd_hash });
            let pol = evaluate_policy_json(entry, &elig);
            return Ok(json!({ "policy": pol, "canConfigure": acc.can_configure, "eligibleReviewerIds": elig, "actorId": actor.id, "replayed": false }));
        }
        let (gid, dec, note) = vote_data.ok_or_else(|| policy_err(400, "invalid"))?;
        let entry = data.review_policies.get_mut(rid).ok_or_else(|| policy_err(409, "conflict"))?;
        let before = evaluate_policy_json(entry, &acc.eligible).ok_or_else(|| policy_err(409, "conflict"))?;
        if !entry.definition.as_ref().is_some_and(|d| d.groups.iter().find(|g| g.id == gid).is_some_and(|g| g.reviewer_ids.contains(&actor.id)))
            || !acc.eligible.contains(&actor.id)
        {
            return Err(policy_err(403, "forbidden"));
        }
        let ready = before.get("groups").and_then(Value::as_array)
            .and_then(|a| a.iter().find(|g| g.get("id").and_then(Value::as_str) == Some(gid.as_str())))
            .and_then(|g| g.get("ready")).and_then(Value::as_bool).unwrap_or(false);
        if dec == "approve" && !ready { return Err(policy_err(409, "unsatisfied")); }
        entry.state_version = next_sv;
        entry.events.push(ReviewPolicyEventRecord {
            id: cmd_id.clone(), policy_version: next_pv, state_version: next_sv, kind: "vote".into(),
            actor_id: actor.id.clone(), created_at: now, command: raw_cmd, group_id: Some(gid), decision: Some(dec), note,
        });
        cap_map(&mut data.review_policy_receipts, MAX_POLICY_RECEIPTS);
        data.review_policy_receipts.insert(rcpt_key, ReviewPolicyReceipt { review_id: rid.into(), actor_id: actor.id.clone(), command_hash: cmd_hash });
        let pol = evaluate_policy_json(entry, &acc.eligible);
        Ok(json!({ "policy": pol, "canConfigure": acc.can_configure, "eligibleReviewerIds": acc.eligible, "actorId": actor.id, "replayed": false }))
    })?;
    Ok(no_store_json(200, &out))
}
