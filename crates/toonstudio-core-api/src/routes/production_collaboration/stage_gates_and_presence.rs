#![forbid(unsafe_code)]
//! 단계 합의 게이트(`StageGateController`, 2개 라우트) 및
//! 휘발성 프레즌스(`PresenceController`, 2개 라우트) 순수 Rust 구현.

use std::collections::BTreeMap;
use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};

use crate::crypto::{format_iso8601_utc, parse_iso8601_ms};
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::routes::domain_store::run_ledger;
use crate::routes::CoreState;
use crate::security_middleware::{ApiError, RequestContext};

use super::ledger::{
    canonical_digest, cap_receipt_map, is_valid_identity, is_valid_uuid, no_store_json, now_ms,
    require_identity, resolve_production_actor, resolve_work_access, IdempotencyReceipt,
    PresenceEntry, PresenceRoomState, PresenceRuntime, ProductionCollaborationLedger,
    StageGateRecord, WorkAccess,
};

pub(super) const STAGE_IDS: [&str; 3] = ["plan", "storyboard", "art"];
pub(super) const MAX_REVISION: i64 = 2_147_483_646;
pub(super) const MAX_ROUNDS_PER_GATE: usize = 50;
const MAX_DECISIONS_PER_ROUND: usize = 50;
pub(super) const PRESENCE_TTL_MS: u64 = 90_000;
pub(super) const LIVE_VIEW_TTL_MS: u64 = 12_000;
const CLOCK_SKEW_MS: i64 = 5_000;
const ENDED_SESSION_RETENTION_MS: i64 = 3_600_000;

pub(crate) fn handle(
    state: &CoreState,
    ledger: &Mutex<ProductionCollaborationLedger>,
    presence: &PresenceRuntime,
    req: &HttpRequest,
    ctx: &RequestContext,
    segs: &[&str],
) -> Result<Option<HttpResponse>, ApiError> {
    match (req.method.clone(), segs) {
        (HttpMethod::Get, ["projects", pid, "episodes", eid, "stage-gates"]) => {
            list_stage_gates(state, ledger, ctx, pid, eid).map(Some)
        }
        (HttpMethod::Post, ["projects", pid, "episodes", eid, "stage-gates", sid, "commands"]) => {
            run_stage_gate_command(state, ledger, req, ctx, pid, eid, sid).map(Some)
        }
        (HttpMethod::Post, ["projects", pid, "presence", "sync"]) => {
            sync_presence(state, ledger, presence, req, ctx, pid).map(Some)
        }
        (HttpMethod::Get, ["projects", pid, "presence"]) => {
            get_presence(state, ledger, presence, req, ctx, pid).map(Some)
        }
        _ => Ok(None),
    }
}

fn bad_req(msg: &str) -> ApiError {
    ApiError::bad_request(msg)
}

fn quota_429(resource: &str, current: usize, limit: usize) -> ApiError {
    ApiError::new(429, json!({"statusCode": 429, "error": "Too Many Requests", "code": "usage_limit_reached", "resource": resource, "current": current, "limit": limit, "message": "이용 한도에 도달했어요. 사용 중인 항목을 정리한 뒤 다시 시도해주세요."}))
}

fn project_work_id(d: &ProductionCollaborationLedger, project_id: &str) -> Option<String> {
    d.projects.get(project_id).and_then(|p| p["workId"].as_str()).map(str::to_string)
}

fn stage_gate_member(state: &CoreState, d: &ProductionCollaborationLedger, project_id: &str, actor_id: &str) -> Result<(String, WorkAccess), ApiError> {
    let work_id = project_work_id(d, project_id).ok_or_else(|| ApiError::not_found("접근 가능한 프로젝트가 없어요."))?;
    let access = resolve_work_access(state, &work_id, actor_id).ok_or_else(|| ApiError::not_found("접근 가능한 프로젝트가 없어요."))?;
    Ok((work_id, access))
}

fn user_display_name(state: &CoreState, user_id: &str) -> String {
    state.storage.find_user_by_id(user_id).and_then(|u| u.name).map(|s| s.trim().to_string()).filter(|s| !s.is_empty()).unwrap_or_else(|| "구성원".to_string())
}

fn stage_own_status(gate: &StageGateRecord) -> Option<&'static str> {
    let decisions = gate.rounds.last()?.get("decisions")?.as_array()?;
    let latest_lead = decisions
        .iter()
        .filter(|d| d["role"].as_str() == Some("lead"))
        .max_by(|a, b| a["decidedAt"].as_str().unwrap_or("").cmp(b["decidedAt"].as_str().unwrap_or("")))?;
    match latest_lead["value"].as_str()? {
        "approve" | "approve-with-conditions" => Some("approved"),
        "request-changes" => Some("changes-requested"),
        "veto" => Some("vetoed"),
        "abstain" => Some("pending"),
        _ => None,
    }
}

fn list_stage_gates(
    state: &CoreState,
    ledger: &Mutex<ProductionCollaborationLedger>,
    ctx: &RequestContext,
    raw_pid: &str,
    raw_eid: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = resolve_production_actor(state, ctx, "로그인이 필요해요.")?;
    let project_id = require_identity(raw_pid, "projectId")?;
    let episode_id = require_identity(raw_eid, "episodeId")?;
    let payload = run_ledger(state, ledger, true, |d| {
        stage_gate_member(state, d, &project_id, &actor.id)?;
        let mut gates = Vec::new();
        let mut prior_approved = true;
        for stage_id in STAGE_IDS {
            let key = format!("stage-gate:{episode_id}:{stage_id}");
            let record = d
                .stage_gates
                .get(&key)
                .filter(|g| g.project_id == project_id && g.episode_id == episode_id);
            let own = record.and_then(stage_own_status);
            let status = if !prior_approved && own.is_none() {
                "locked"
            } else {
                own.unwrap_or("pending")
            };
            prior_approved = prior_approved && status == "approved";
            if let Some(gate) = record {
                let lead_name = gate
                    .lead_reviewer_id
                    .as_deref()
                    .map(|uid| user_display_name(state, uid))
                    .unwrap_or_default();
                gates.push(json!({
                    "id": gate.id,
                    "projectId": gate.project_id,
                    "episodeId": gate.episode_id,
                    "stageId": gate.stage_id,
                    "leadReviewerId": gate.lead_reviewer_id,
                    "leadReviewerName": lead_name,
                    "rounds": gate.rounds,
                    "revision": gate.revision,
                    "status": status,
                }));
            }
        }
        Ok(json!({
            "projectId": project_id,
            "episodeId": episode_id,
            "gates": gates,
            "serverTime": format_iso8601_utc(now_ms()),
        }))
    })?;
    Ok(no_store_json(200, &payload))
}

#[derive(Deserialize, Serialize)]
#[serde(tag = "type", rename_all = "kebab-case", deny_unknown_fields)]
pub(super) enum StageGateCommandDto {
    #[serde(rename_all = "camelCase")]
    AssignLead {
        mutation_id: String,
        expected_revision: i64,
        lead_reviewer_id: String,
    },
    #[serde(rename_all = "camelCase")]
    SubmitRound {
        mutation_id: String,
        expected_revision: i64,
        revision_ref: Option<String>,
    },
    #[serde(rename_all = "camelCase")]
    RecordDecision {
        mutation_id: String,
        expected_revision: i64,
        round: i64,
        value: String,
        reason: String,
        conditions: Vec<String>,
        pin_thread_ids: Vec<String>,
    },
}

fn de_some_value<'de, D: serde::Deserializer<'de>>(d: D) -> Result<Option<Value>, D::Error> {
    Value::deserialize(d).map(Some)
}

fn de_required_nullable_str<'de, D: serde::Deserializer<'de>>(d: D) -> Result<Option<String>, D::Error> {
    Option::<String>::deserialize(d)
}

pub(super) fn validate_stage_cmd(req: &HttpRequest) -> Result<(String, i64, StageGateCommandDto), ApiError> {
    let raw_obj: Map<String, Value> =
        serde_json::from_slice(&req.body).map_err(|_| bad_req("요청 형식이 올바르지 않아요."))?;
    let mut cmd: StageGateCommandDto = serde_json::from_value(Value::Object(raw_obj.clone()))
        .map_err(|_| bad_req("요청 형식이 올바르지 않아요."))?;
    if matches!(cmd, StageGateCommandDto::SubmitRound { .. }) && !raw_obj.contains_key("revisionRef") {
        return Err(bad_req("요청 형식이 올바르지 않아요."));
    }
    let (mut_id, exp_rev) = match &mut cmd {
        StageGateCommandDto::AssignLead {
            mutation_id,
            expected_revision,
            lead_reviewer_id,
        } => {
            *lead_reviewer_id = lead_reviewer_id.trim().to_string();
            if !is_valid_identity(lead_reviewer_id) {
                return Err(bad_req("요청 형식이 올바르지 않아요."));
            }
            (mutation_id, *expected_revision)
        }
        StageGateCommandDto::SubmitRound {
            mutation_id,
            expected_revision,
            revision_ref,
        } => {
            if let Some(r) = revision_ref {
                let t = r.trim().to_string();
                if t.is_empty() || t.chars().count() > 320 {
                    return Err(bad_req("요청 형식이 올바르지 않아요."));
                }
                *r = t;
            }
            (mutation_id, *expected_revision)
        }
        StageGateCommandDto::RecordDecision {
            mutation_id,
            expected_revision,
            round,
            value,
            reason,
            conditions,
            pin_thread_ids,
        } => {
            if !(1..=MAX_ROUNDS_PER_GATE as i64).contains(round)
                || !matches!(
                    value.as_str(),
                    "approve"
                        | "approve-with-conditions"
                        | "request-changes"
                        | "veto"
                        | "abstain"
                )
                || reason.chars().count() > 2_000
                || conditions.len() > 20
                || conditions.iter().any(|c| c.chars().count() > 300)
                || pin_thread_ids.len() > 50
            {
                return Err(bad_req("요청 형식이 올바르지 않아요."));
            }
            for p in pin_thread_ids.iter_mut() {
                *p = p.trim().to_string();
                if !is_valid_identity(p) {
                    return Err(bad_req("요청 형식이 올바르지 않아요."));
                }
            }
            (mutation_id, *expected_revision)
        }
    };
    let normalized_mut = mut_id.trim().to_ascii_lowercase();
    if !is_valid_uuid(&normalized_mut) || !(0..=MAX_REVISION).contains(&exp_rev) {
        return Err(bad_req("요청 형식이 올바르지 않아요."));
    }
    *mut_id = normalized_mut.clone();
    Ok((normalized_mut, exp_rev, cmd))
}

fn run_stage_gate_command(
    state: &CoreState,
    ledger: &Mutex<ProductionCollaborationLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    raw_pid: &str,
    raw_eid: &str,
    raw_sid: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = resolve_production_actor(state, ctx, "로그인이 필요해요.")?;
    let project_id = require_identity(raw_pid, "projectId")?;
    let episode_id = require_identity(raw_eid, "episodeId")?;
    if !STAGE_IDS.contains(&raw_sid) {
        return Err(bad_req("유효하지 않은 단계 ID예요."));
    }
    let stage_id = raw_sid.to_string();
    let (mutation_id, expected_revision, cmd) = validate_stage_cmd(req)?;
    let gate_id = format!("stage-gate:{episode_id}:{stage_id}");
    let digest = canonical_digest(&json!({
        "gateId": gate_id, "projectId": project_id, "episodeId": episode_id,
        "stageId": stage_id, "input": serde_json::to_value(&cmd).unwrap_or(Value::Null),
    }));

    let result = run_ledger(state, ledger, false, |d| {
        let (work_id, access) = stage_gate_member(state, d, &project_id, &actor.id)?;
        let receipt_key = format!("{}:{mutation_id}", actor.id);
        if let Some(prev) = d.stage_gate_receipts.get(&receipt_key) {
            if prev.request_digest != digest {
                return Err(ApiError::conflict(
                    "idempotency_key_reuse",
                    "같은 요청 ID의 내용이 달라요.",
                    None,
                ));
            }
            return Ok(prev.response.clone());
        }
        let current_rev = d
            .stage_gates
            .get(&gate_id)
            .filter(|g| g.project_id == project_id)
            .map(|g| g.revision)
            .unwrap_or(0);
        if expected_revision != current_rev {
            return Err(ApiError::conflict(
                "revision_conflict",
                "다른 기기에서 먼저 변경됐어요. 최신 게이트를 다시 불러온 뒤 시도해 주세요.",
                Some(json!({ "currentRevision": current_rev })),
            ));
        }
        let now_iso = format_iso8601_utc(now_ms());
        let mut gate = d
            .stage_gates
            .get(&gate_id)
            .filter(|g| g.project_id == project_id)
            .cloned()
            .unwrap_or_else(|| StageGateRecord {
                id: gate_id.clone(),
                project_id: project_id.clone(),
                episode_id: episode_id.clone(),
                stage_id: stage_id.clone(),
                lead_reviewer_id: None,
                revision: 0,
                rounds: Vec::new(),
                created_at: now_iso.clone(),
                updated_at: now_iso.clone(),
            });

        match cmd {
            StageGateCommandDto::AssignLead { lead_reviewer_id, .. } => {
                if !matches!(access.role, "owner" | "admin") {
                    return Err(ApiError::forbidden("리드 지정은 작품 소유자나 관리자만 할 수 있어요."));
                }
                let active = state
                    .storage
                    .find_user_by_id(&lead_reviewer_id)
                    .is_some_and(|u| u.status == "active");
                if !active || resolve_work_access(state, &work_id, &lead_reviewer_id).is_none() {
                    return Err(bad_req("리드 리뷰어는 이 프로젝트의 구성원이어야 해요."));
                }
                gate.lead_reviewer_id = Some(lead_reviewer_id);
            }
            StageGateCommandDto::SubmitRound { revision_ref, .. } => {
                if matches!(access.role, "commenter" | "viewer") {
                    return Err(ApiError::forbidden("제출은 편집 권한이 있는 구성원만 할 수 있어요."));
                }
                if gate.rounds.len() >= MAX_ROUNDS_PER_GATE {
                    return Err(quota_429("roundsPerGate", gate.rounds.len(), MAX_ROUNDS_PER_GATE));
                }
                let next_round = gate
                    .rounds
                    .iter()
                    .filter_map(|r| r["round"].as_i64())
                    .max()
                    .unwrap_or(0)
                    + 1;
                gate.rounds.push(json!({
                    "round": next_round, "submittedById": actor.id, "submittedByName": actor.name,
                    "revisionRef": revision_ref, "submittedAt": now_iso, "decisions": [],
                }));
            }
            StageGateCommandDto::RecordDecision {
                round, value, reason, conditions, pin_thread_ids, ..
            } => {
                if access.role == "viewer" {
                    return Err(ApiError::forbidden("판정은 보기 전용 구성원을 제외한 구성원만 남길 수 있어요."));
                }
                let Some(lead_id) = gate.lead_reviewer_id.as_deref() else {
                    return Err(ApiError::conflict(
                        "lead_not_assigned",
                        "아직 검수 리드가 지정되지 않았어요. 리드를 먼저 지정해 주세요.",
                        None,
                    ));
                };
                let norm_conds: Vec<String> = conditions
                    .into_iter()
                    .map(|c| c.trim().to_string())
                    .filter(|c| !c.is_empty())
                    .collect();
                if matches!(value.as_str(), "request-changes" | "veto") && reason.trim().is_empty() {
                    return Err(ApiError::new(
                        400,
                        json!({"statusCode": 400, "error": "Bad Request", "code": "reason-required", "message": "반려하려면 이유를 적어 주세요."}),
                    ));
                }
                if value == "approve-with-conditions" && norm_conds.is_empty() {
                    return Err(ApiError::new(
                        400,
                        json!({"statusCode": 400, "error": "Bad Request", "code": "conditions-required", "message": "조건부 승인은 조건을 적어야 해요."}),
                    ));
                }
                let decisions = gate
                    .rounds
                    .iter_mut()
                    .find(|r| r["round"].as_i64() == Some(round))
                    .and_then(|r| r["decisions"].as_array_mut())
                    .ok_or_else(|| ApiError::not_found("제출된 라운드가 없어요."))?;
                if decisions.len() >= MAX_DECISIONS_PER_ROUND {
                    return Err(quota_429("decisionsPerRound", decisions.len(), MAX_DECISIONS_PER_ROUND));
                }
                let role = if actor.id == lead_id { "lead" } else { "participant" };
                decisions.push(json!({
                    "reviewerId": actor.id, "reviewerName": actor.name, "role": role,
                    "value": value, "reason": reason, "conditions": norm_conds,
                    "pinThreadIds": pin_thread_ids, "decidedAt": now_iso,
                }));
            }
        }

        gate.revision = current_rev + 1;
        gate.updated_at = now_iso.clone();
        let revision = gate.revision;
        d.stage_gates.insert(gate_id.clone(), gate);
        let response = json!({ "gateId": gate_id, "revision": revision });
        cap_receipt_map(&mut d.stage_gate_receipts);
        d.stage_gate_receipts.insert(
            receipt_key,
            IdempotencyReceipt {
                request_digest: digest,
                response: response.clone(),
                created_at: now_iso,
            },
        );
        Ok(response)
    })?;
    Ok(no_store_json(201, &result))
}

// --- 휘발성 프레즌스 (PresenceRuntime 전용, ledger 미기록) ---

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct PresenceEntryDto {
    page_id: String, actor_id: String, display_name: String, mode: String, heartbeat_at: String,
    #[serde(default, deserialize_with = "de_some_value", skip_serializing_if = "Option::is_none")]
    stage_id: Option<Value>,
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct CursorDto { x: f64, y: f64 }

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct LiveViewDto {
    actor_id: String, display_name: String, page_id: String,
    #[serde(default, deserialize_with = "de_some_value", skip_serializing_if = "Option::is_none")]
    stage_id: Option<Value>,
    cursor: Option<CursorDto>, scroll_x: f64, scroll_y: f64, zoom: f64, updated_at: String, interacted_at: String,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct ReviewSessionDto {
    id: String, scope_id: String, host_actor_id: String, state: String, started_at: String,
    #[serde(deserialize_with = "de_required_nullable_str")] ended_at: Option<String>,
    participants: Vec<Value>, decisions: Vec<Value>,
    #[serde(flatten)] extra: Map<String, Value>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct PresenceSyncDto {
    episode_id: String, page_id: String, presence: Vec<PresenceEntryDto>,
    live_view: Option<LiveViewDto>, session: Option<ReviewSessionDto>, leaving: bool,
}

fn require_presence_view(
    state: &CoreState,
    ledger: &Mutex<ProductionCollaborationLedger>,
    project_id: &str,
    actor_id: &str,
) -> Result<(), ApiError> {
    let _ = run_ledger(state, ledger, true, |d| {
        let work_id = project_work_id(d, project_id)
            .ok_or_else(|| ApiError::not_found("제작 프로젝트를 찾을 수 없어요."))?;
        let access = resolve_work_access(state, &work_id, actor_id)
            .filter(|a| a.view)
            .ok_or_else(|| ApiError::forbidden("프로젝트 접근 권한이 없어요."))?;
        Ok(access.to_json())
    })?;
    Ok(())
}

pub(super) fn is_fresh(at_ms: i64, ttl_ms: u64, now: u64) -> bool {
    let age = (now as i64) - at_ms;
    age >= -CLOCK_SKEW_MS && age <= (ttl_ms as i64)
}

pub(super) fn check_opt_stage_id(v: &mut Option<Value>) -> Result<(), ApiError> {
    if let Some(val) = v {
        match val {
            Value::Null => {}
            Value::String(s) if is_valid_identity(s) => *s = s.trim().to_string(),
            _ => return Err(bad_req("stageId 형식이 올바르지 않아요.")),
        }
    }
    Ok(())
}

pub(super) fn session_wins(incoming: &Value, current: &Value) -> bool {
    let (in_id, cur_id) = (incoming["id"].as_str().unwrap_or(""), current["id"].as_str().unwrap_or(""));
    if in_id != cur_id {
        return incoming["startedAt"].as_str().unwrap_or("") < current["startedAt"].as_str().unwrap_or("");
    }
    let (in_st, cur_st) = (incoming["state"].as_str().unwrap_or(""), current["state"].as_str().unwrap_or(""));
    if in_st != cur_st {
        return in_st == "ended";
    }
    incoming["decisions"].as_array().map_or(0, Vec::len) >= current["decisions"].as_array().map_or(0, Vec::len)
}

fn prune_rooms(rooms: &mut BTreeMap<String, PresenceRoomState>, project_id: &str, now: u64) {
    let page_pfx = format!("page:{project_id}:");
    let sess_pfx = format!("session:{project_id}:");
    rooms.retain(|k, room| {
        if k.starts_with(&page_pfx) {
            room.presence_by_actor.retain(|_, e| is_fresh(e.updated_at_ms as i64, PRESENCE_TTL_MS, now));
            room.live_views_by_actor.retain(|_, e| is_fresh(e.updated_at_ms as i64, LIVE_VIEW_TTL_MS, now));
            !(room.presence_by_actor.is_empty() && room.live_views_by_actor.is_empty())
        } else if k.starts_with(&sess_pfx) {
            room.presence_by_actor.retain(|_, e| {
                let ended = e.payload["state"].as_str() == Some("ended");
                let ended_ms = e.payload["endedAt"].as_str().and_then(parse_iso8601_ms);
                !(ended && ended_ms.is_some_and(|ms| (now as i64) - ms > ENDED_SESSION_RETENTION_MS))
            });
            !room.presence_by_actor.is_empty()
        } else {
            true
        }
    });
}

pub(super) fn snapshot_locked(
    rooms: &mut BTreeMap<String, PresenceRoomState>,
    project_id: &str,
    episode_id: &str,
    page_id: &str,
    now: u64,
) -> Value {
    prune_rooms(rooms, project_id, now);
    let page_key = format!("page:{project_id}:{page_id}");
    let sess_key = format!("session:{project_id}:{episode_id}");
    let mut presence: Vec<Value> = rooms
        .get(&page_key)
        .map(|r| r.presence_by_actor.values().map(|e| e.payload.clone()).collect())
        .unwrap_or_default();
    presence.sort_by(|a, b| {
        (a["pageId"].as_str().unwrap_or(""), a["actorId"].as_str().unwrap_or(""))
            .cmp(&(b["pageId"].as_str().unwrap_or(""), b["actorId"].as_str().unwrap_or("")))
    });
    let mut live_views: Vec<Value> = rooms
        .get(&page_key)
        .map(|r| r.live_views_by_actor.values().map(|e| e.payload.clone()).collect())
        .unwrap_or_default();
    live_views.sort_by(|a, b| a["actorId"].as_str().unwrap_or("").cmp(b["actorId"].as_str().unwrap_or("")));
    let session = rooms
        .get(&sess_key)
        .and_then(|r| r.presence_by_actor.get("session"))
        .map(|e| e.payload.clone())
        .unwrap_or(Value::Null);
    json!({ "presence": presence, "liveViews": live_views, "session": session })
}

pub(super) fn presence_503() -> ApiError {
    ApiError::new(503, json!({"statusCode": 503, "error": "Service Unavailable", "code": "presence_unavailable"}))
}

pub(super) struct ParsedPresenceSync {
    pub episode_id: String,
    pub page_id: String,
    pub leaving: bool,
    pub entries: Vec<(String, String, i64, Value)>,
    pub live_view: Option<(String, String, i64, Value)>,
    pub session: Option<(String, String, Value)>,
}

pub(super) fn parse_presence_sync(req: &HttpRequest) -> Result<ParsedPresenceSync, ApiError> {
    let raw_obj: Map<String, Value> =
        serde_json::from_slice(&req.body).map_err(|_| bad_req("프레즌스 본문 형식이 올바르지 않아요."))?;
    if !raw_obj.contains_key("liveView") || !raw_obj.contains_key("session") {
        return Err(bad_req("프레즌스 본문 형식이 올바르지 않아요."));
    }
    if let Some(Value::Object(lv_obj)) = raw_obj.get("liveView") {
        if !lv_obj.contains_key("cursor") { return Err(bad_req("liveView.cursor 필드가 필요해요.")); }
    }
    if let Some(Value::Object(s_obj)) = raw_obj.get("session") {
        if !s_obj.contains_key("endedAt") { return Err(bad_req("session.endedAt 필드가 필요해요.")); }
    }
    let mut dto: PresenceSyncDto = serde_json::from_value(Value::Object(raw_obj))
        .map_err(|_| bad_req("프레즌스 본문 형식이 올바르지 않아요."))?;
    let episode_id = require_identity(&dto.episode_id, "episodeId")?;
    let page_id = require_identity(&dto.page_id, "pageId")?;
    if dto.presence.len() > 64 { return Err(bad_req("presence 항목은 최대 64개까지 허용해요.")); }
    let mut entries = Vec::with_capacity(dto.presence.len());
    for mut e in dto.presence {
        e.page_id = require_identity(&e.page_id, "pageId")?;
        e.actor_id = require_identity(&e.actor_id, "actorId")?;
        e.display_name = e.display_name.trim().to_string();
        if e.display_name.is_empty() || e.display_name.chars().count() > 80 || !matches!(e.mode.as_str(), "editing" | "viewing") {
            return Err(bad_req("presence 항목 값이 올바르지 않아요."));
        }
        let hb_ms = parse_iso8601_ms(&e.heartbeat_at).ok_or_else(|| bad_req("heartbeatAt 형식이 올바르지 않아요."))?;
        check_opt_stage_id(&mut e.stage_id)?;
        let val = serde_json::to_value(&e).map_err(|_| bad_req("presence 직렬화 실패"))?;
        entries.push((e.page_id, e.actor_id, hb_ms, val));
    }
    let live_view = if let Some(mut lv) = dto.live_view {
        lv.actor_id = require_identity(&lv.actor_id, "liveView.actorId")?;
        lv.page_id = require_identity(&lv.page_id, "liveView.pageId")?;
        lv.display_name = lv.display_name.trim().to_string();
        let unit = |v: f64| v.is_finite() && (0.0..=1.0).contains(&v);
        if lv.display_name.is_empty() || lv.display_name.chars().count() > 80
            || !unit(lv.scroll_x) || !unit(lv.scroll_y) || !(lv.zoom.is_finite() && (0.1..=8.0).contains(&lv.zoom))
            || lv.cursor.as_ref().is_some_and(|c| !unit(c.x) || !unit(c.y))
        { return Err(bad_req("liveView 값이 올바르지 않아요.")); }
        let upd_ms = parse_iso8601_ms(&lv.updated_at).ok_or_else(|| bad_req("liveView.updatedAt 오류"))?;
        if parse_iso8601_ms(&lv.interacted_at).is_none() { return Err(bad_req("liveView.interactedAt 오류")); }
        check_opt_stage_id(&mut lv.stage_id)?;
        let val = serde_json::to_value(&lv).map_err(|_| bad_req("liveView 직렬화 실패"))?;
        Some((lv.page_id, lv.actor_id, upd_ms, val))
    } else { None };
    let session = if let Some(s) = dto.session.take() {
        let sid = require_identity(&s.id, "session.id")?;
        let scope_id = require_identity(&s.scope_id, "session.scopeId")?;
        require_identity(&s.host_actor_id, "session.hostActorId")?;
        if !matches!(s.state.as_str(), "live" | "ended") || parse_iso8601_ms(&s.started_at).is_none()
            || s.ended_at.as_deref().is_some_and(|t| parse_iso8601_ms(t).is_none())
            || s.participants.len() > 200 || s.decisions.len() > 500
        { return Err(bad_req("session 값이 올바르지 않아요.")); }
        let val = serde_json::to_value(&s).map_err(|_| bad_req("session 직렬화 실패"))?;
        Some((sid, scope_id, val))
    } else { None };
    Ok(ParsedPresenceSync { episode_id, page_id, leaving: dto.leaving, entries, live_view, session })
}

pub(super) fn apply_presence_sync_runtime(
    presence: &PresenceRuntime, project_id: &str, actor_id: &str, parsed: ParsedPresenceSync,
) -> Result<Value, ApiError> {
    let now = now_ms();
    let mut rooms = presence.rooms.lock().map_err(|_| presence_503())?;
    let page_key = format!("page:{project_id}:{}", parsed.page_id);
    let page_pfx = format!("page:{project_id}:");
    if parsed.leaving {
        if let Some(r) = rooms.get_mut(&page_key) { r.presence_by_actor.retain(|_, e| e.owner_user_id != actor_id); }
        for (k, r) in rooms.iter_mut() {
            if k.starts_with(&page_pfx) { r.live_views_by_actor.retain(|_, e| e.owner_user_id != actor_id); }
        }
    } else {
        {
            let room = rooms.entry(page_key.clone()).or_default();
            for (ep, aid, hb_ms, val) in parsed.entries {
                if ep != parsed.page_id || hb_ms < 0 { continue; }
                if let Some(ex) = room.presence_by_actor.get(&aid) {
                    if (ex.owner_user_id != actor_id && is_fresh(ex.updated_at_ms as i64, PRESENCE_TTL_MS, now)) || (hb_ms as u64) < ex.updated_at_ms { continue; }
                }
                room.presence_by_actor.insert(aid, PresenceEntry { owner_user_id: actor_id.into(), payload: val, updated_at_ms: hb_ms as u64, session_id: String::new() });
            }
        }
        if let Some((lv_page, lv_actor, upd_ms, val)) = parsed.live_view {
            if lv_page == parsed.page_id && upd_ms >= 0 {
                let blocked = rooms.iter().any(|(k, r)| k.starts_with(&page_pfx) && r.live_views_by_actor.get(&lv_actor).is_some_and(|ex| (ex.owner_user_id != actor_id && is_fresh(ex.updated_at_ms as i64, LIVE_VIEW_TTL_MS, now)) || (upd_ms as u64) < ex.updated_at_ms));
                if !blocked {
                    for (k, r) in rooms.iter_mut() { if k.starts_with(&page_pfx) && k != &page_key { r.live_views_by_actor.remove(&lv_actor); } }
                    rooms.entry(page_key).or_default().live_views_by_actor.insert(lv_actor, PresenceEntry { owner_user_id: actor_id.into(), payload: val, updated_at_ms: upd_ms as u64, session_id: String::new() });
                }
            }
        }
        if let Some((sid, scope_id, val)) = parsed.session {
            if scope_id == parsed.episode_id {
                let sess_key = format!("session:{project_id}:{}", parsed.episode_id);
                let room = rooms.entry(sess_key).or_default();
                if room.presence_by_actor.get("session").is_none_or(|ex| session_wins(&val, &ex.payload)) {
                    room.presence_by_actor.insert("session".into(), PresenceEntry { owner_user_id: actor_id.into(), payload: val, updated_at_ms: now, session_id: sid });
                }
            }
        }
    }
    Ok(snapshot_locked(&mut rooms, project_id, &parsed.episode_id, &parsed.page_id, now))
}

fn sync_presence(
    state: &CoreState,
    ledger: &Mutex<ProductionCollaborationLedger>,
    presence: &PresenceRuntime,
    req: &HttpRequest,
    ctx: &RequestContext,
    raw_pid: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = resolve_production_actor(state, ctx, "로그인이 필요해요.")?;
    let project_id = require_identity(raw_pid, "projectId")?;
    let parsed = parse_presence_sync(req)?;
    require_presence_view(state, ledger, &project_id, &actor.id)?;
    let snap = apply_presence_sync_runtime(presence, &project_id, &actor.id, parsed)?;
    Ok(no_store_json(201, &snap))
}

fn get_presence(
    state: &CoreState,
    ledger: &Mutex<ProductionCollaborationLedger>,
    presence: &PresenceRuntime,
    req: &HttpRequest,
    ctx: &RequestContext,
    raw_pid: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = resolve_production_actor(state, ctx, "로그인이 필요해요.")?;
    let project_id = require_identity(raw_pid, "projectId")?;
    let episode_id = require_identity(req.query_first("episodeId").unwrap_or(""), "episodeId")?;
    let page_id = require_identity(req.query_first("pageId").unwrap_or(""), "pageId")?;
    require_presence_view(state, ledger, &project_id, &actor.id)?;
    let mut rooms = presence.rooms.lock().map_err(|_| presence_503())?;
    let snap = snapshot_locked(&mut rooms, &project_id, &episode_id, &page_id, now_ms());
    Ok(no_store_json(200, &snap))
}
