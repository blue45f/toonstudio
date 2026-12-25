#![forbid(unsafe_code)]
//! 시나리오 노드 독립 원장 (`studio_scenario_node`) 및 CAS·용량·실행 영수증 관리.

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::BTreeMap;
use std::sync::Mutex;

use super::super::domain_store::{run_ledger, Ledger};
use super::super::CoreState;
use super::types::{
    invalid_input, is_scenario_id, ScenarioNodeGraphDocument, SCENARIO_GRAPH_MAX_BYTES,
};
use crate::crypto::{format_iso8601_utc, sha256_hex};
use crate::security_middleware::ApiError;

pub(super) const MAX_PROJECTS_PER_USER: usize = 100;
pub(super) const MAX_LEDGER_BYTES: usize = 8 * 1024 * 1024;
pub(super) const MAX_DISPATCHES_TOTAL: usize = 4_096;
pub(super) const DISPATCH_ACTIVE_WINDOW_MS: u64 = 60_000;
pub(super) const DISPATCH_RATE_WINDOW_MS: u64 = 3_600_000;
pub(super) const DISPATCH_MAX_PER_HOUR: usize = 10;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StoredScenarioProject {
    pub graph: ScenarioNodeGraphDocument,
    pub revision: u64,
    pub updated_at_ms: u64,
    pub graph_hash: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StoredScenarioDispatch {
    pub id: String,
    pub user_id: String,
    pub project_id: String,
    pub project_revision: u64,
    pub key_hash: String,
    pub request_hash: String,
    pub state: String,
    pub prompt_id: Option<String>,
    pub origin: Option<String>,
    pub created_at_ms: u64,
    pub updated_at_ms: u64,
}

impl StoredScenarioDispatch {
    pub(super) fn effective_state(&self, now_ms: u64) -> &str {
        if self.state == "submitting" && now_ms.saturating_sub(self.created_at_ms) >= DISPATCH_ACTIVE_WINDOW_MS {
            "unknown"
        } else {
            self.state.as_str()
        }
    }

    pub(super) fn to_response_json(&self, now_ms: u64, replayed: bool, receipt_stored: bool) -> Value {
        let state = self.effective_state(now_ms);
        json!({
            "requestId": self.id,
            "state": state,
            "promptId": if state == "accepted" { self.prompt_id.clone() } else { None },
            "origin": if state == "accepted" { self.origin.clone() } else { None },
            "replayed": replayed,
            "receiptStored": receipt_stored,
        })
    }
}

#[derive(Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScenarioNodeLedger {
    #[serde(default)]
    pub revision: u64,
    #[serde(default)]
    pub projects: BTreeMap<String, BTreeMap<String, StoredScenarioProject>>,
    #[serde(default)]
    pub dispatches: BTreeMap<String, StoredScenarioDispatch>,
}

impl Ledger for ScenarioNodeLedger {
    const NAME: &'static str = "studio_scenario_node";

    fn valid(&self) -> bool {
        if self.dispatches.len() > MAX_DISPATCHES_TOTAL {
            return false;
        }
        for user_projects in self.projects.values() {
            if user_projects.len() > MAX_PROJECTS_PER_USER {
                return false;
            }
            for (pid, proj) in user_projects {
                if !is_scenario_id(pid) || proj.graph.project_id != *pid || proj.revision == 0 {
                    return false;
                }
                let Ok(bytes) = serde_json::to_vec(&proj.graph) else {
                    return false;
                };
                if bytes.len() > SCENARIO_GRAPH_MAX_BYTES {
                    return false;
                }
            }
        }
        for d in self.dispatches.values() {
            if !is_scenario_id(&d.id)
                || !matches!(d.state.as_str(), "submitting" | "accepted" | "unknown")
                || d.key_hash.len() != 64
                || d.request_hash.len() != 64
            {
                return false;
            }
        }
        serde_json::to_vec(self).is_ok_and(|b| b.len() <= MAX_LEDGER_BYTES)
    }
}

pub(super) fn not_found_code(code: &str, msg: &str) -> ApiError {
    ApiError::new(404, json!({ "statusCode": 404, "error": "Not Found", "code": code, "message": msg }))
}

pub(super) fn dispatch_capacity_503(msg: &str) -> ApiError {
    ApiError::new(
        503,
        json!({
            "statusCode": 503,
            "error": "Service Unavailable",
            "code": "SCENARIO_DISPATCH_CAPACITY",
            "message": msg,
        }),
    )
}

pub(super) fn within_ledger_byte_budget(data: &ScenarioNodeLedger) -> bool {
    serde_json::to_vec(data).is_ok_and(|b| b.len() <= MAX_LEDGER_BYTES)
}

pub(super) fn project_to_json(p: &StoredScenarioProject) -> Value {
    json!({
        "graph": p.graph,
        "revision": p.revision,
        "updatedAtIso": format_iso8601_utc(p.updated_at_ms),
    })
}

pub(super) fn save_project_in_ledger(
    data: &mut ScenarioNodeLedger,
    user_id: &str,
    graph: ScenarioNodeGraphDocument,
    expected_revision: u64,
    now_ms: u64,
) -> Result<StoredScenarioProject, ApiError> {
    let serialized = serde_json::to_vec(&graph).map_err(|_| invalid_input("시나리오 그래프 직렬화에 실패했어요."))?;
    if serialized.len() > SCENARIO_GRAPH_MAX_BYTES {
        return Err(invalid_input("시나리오 그래프는 UTF-8 512KiB 이하로 저장해 주세요."));
    }
    let hash = sha256_hex(&serialized);
    let pid = graph.project_id.clone();

    if let Some(existing) = data.projects.get(user_id).and_then(|m| m.get(&pid)) {
        if existing.revision == expected_revision.saturating_add(1) && existing.graph_hash == hash {
            return Ok(existing.clone());
        }
        if existing.revision != expected_revision {
            return Err(ApiError::conflict(
                "SCENARIO_REVISION_CONFLICT",
                "다른 창에서 저장본을 변경했어요. 현재 원고를 보관한 뒤 저장본을 다시 불러와 주세요.",
                None,
            ));
        }
    } else {
        if expected_revision != 0 {
            return Err(not_found_code("SCENARIO_PROJECT_NOT_FOUND", "저장된 시나리오를 찾을 수 없어요."));
        }
        let user_count = data.projects.get(user_id).map_or(0, BTreeMap::len);
        if user_count >= MAX_PROJECTS_PER_USER {
            return Err(ApiError::conflict(
                "SCENARIO_PROJECT_LIMIT",
                "시나리오 저장·실행 조건을 확인해 주세요. 기존 원고와 실행 영수증은 보존했어요.",
                None,
            ));
        }
    }

    let next_rev = expected_revision.saturating_add(1);
    let saved = StoredScenarioProject {
        graph,
        revision: next_rev,
        updated_at_ms: now_ms,
        graph_hash: hash,
    };
    let prev_revision = data.revision;
    let prev = data
        .projects
        .entry(user_id.to_string())
        .or_default()
        .insert(pid.clone(), saved.clone());
    data.revision = prev_revision.saturating_add(1);
    if !within_ledger_byte_budget(data) {
        if let Some(user_map) = data.projects.get_mut(user_id) {
            if let Some(old) = prev {
                user_map.insert(pid, old);
            } else {
                user_map.remove(&pid);
            }
        }
        data.revision = prev_revision;
        return Err(ApiError::conflict(
            "SCENARIO_PROJECT_LIMIT",
            "시나리오 저장소 용량 한도를 초과했어요. 기존 원고는 보존했어요.",
            None,
        ));
    }
    Ok(saved)
}

pub(super) struct ClaimDispatchParams<'a> {
    pub user_id: &'a str,
    pub project_id: &'a str,
    pub expected_revision: u64,
    pub dispatch_id: &'a str,
    pub key_hash: &'a str,
    pub request_hash: &'a str,
    pub now_ms: u64,
}

pub(super) fn claim_dispatch_in_ledger(
    data: &mut ScenarioNodeLedger,
    p: &ClaimDispatchParams<'_>,
) -> Result<Value, ApiError> {
    if let Some(old) = data.dispatches.get(p.dispatch_id) {
        if old.request_hash != p.request_hash {
            return Err(ApiError::conflict(
                "SCENARIO_KEY_REUSED",
                "시나리오 저장·실행 조건을 확인해 주세요. 기존 원고와 실행 영수증은 보존했어요.",
                None,
            ));
        }
        return Ok(json!({ "replayed": true, "receipt": old.to_response_json(p.now_ms, true, true) }));
    }
    let proj = data
        .projects
        .get(p.user_id)
        .and_then(|m| m.get(p.project_id))
        .ok_or_else(|| not_found_code("SCENARIO_PROJECT_NOT_FOUND", "저장된 시나리오를 찾을 수 없어요."))?;
    if proj.revision != p.expected_revision {
        return Err(ApiError::conflict(
            "SCENARIO_REVISION_CONFLICT",
            "다른 창에서 저장본을 변경했어요. 현재 원고를 보관한 뒤 저장본을 다시 불러와 주세요.",
            None,
        ));
    }
    let active_cnt = data
        .dispatches
        .values()
        .filter(|d| {
            d.user_id == p.user_id
                && d.state == "submitting"
                && p.now_ms.saturating_sub(d.created_at_ms) < DISPATCH_ACTIVE_WINDOW_MS
        })
        .count();
    if active_cnt > 0 {
        return Err(ApiError::conflict(
            "SCENARIO_DISPATCH_BUSY",
            "진행 중인 시나리오 실행이 끝난 뒤 다시 시도해 주세요.",
            None,
        ));
    }
    let recent_cnt = data
        .dispatches
        .values()
        .filter(|d| {
            d.user_id == p.user_id && p.now_ms.saturating_sub(d.created_at_ms) < DISPATCH_RATE_WINDOW_MS
        })
        .count();
    if recent_cnt >= DISPATCH_MAX_PER_HOUR {
        return Err(ApiError::conflict(
            "SCENARIO_DISPATCH_LIMIT",
            "시간당 시나리오 실행 한도를 초과했어요. 잠시 뒤 다시 시도해 주세요.",
            None,
        ));
    }

    let mut removed_for_rollback: Vec<(String, StoredScenarioDispatch)> = Vec::new();
    if data.dispatches.len() >= MAX_DISPATCHES_TOTAL {
        let cutoff = p.now_ms.saturating_sub(DISPATCH_RATE_WINDOW_MS);
        let expired: Vec<String> = data
            .dispatches
            .iter()
            .filter(|(_, d)| d.created_at_ms < cutoff)
            .map(|(k, _)| k.clone())
            .collect();
        for k in expired {
            if let Some(old) = data.dispatches.remove(&k) {
                removed_for_rollback.push((k, old));
            }
        }
    }
    while data.dispatches.len() >= MAX_DISPATCHES_TOTAL {
        let oldest_evictable = data
            .dispatches
            .iter()
            .filter(|(_, d)| d.effective_state(p.now_ms) != "submitting")
            .min_by(|(ka, a), (kb, b)| {
                a.created_at_ms.cmp(&b.created_at_ms).then_with(|| ka.cmp(kb))
            })
            .map(|(k, _)| k.clone());
        let Some(evict_key) = oldest_evictable else {
            for (k, old) in removed_for_rollback {
                data.dispatches.insert(k, old);
            }
            return Err(dispatch_capacity_503(
                "시나리오 실행 대기열이 가득 찼어요. 잠시 뒤 다시 시도해 주세요.",
            ));
        };
        if let Some(old) = data.dispatches.remove(&evict_key) {
            removed_for_rollback.push((evict_key, old));
        }
    }

    let rec = StoredScenarioDispatch {
        id: p.dispatch_id.to_string(),
        user_id: p.user_id.to_string(),
        project_id: p.project_id.to_string(),
        project_revision: p.expected_revision,
        key_hash: p.key_hash.to_string(),
        request_hash: p.request_hash.to_string(),
        state: "submitting".into(),
        prompt_id: None,
        origin: None,
        created_at_ms: p.now_ms,
        updated_at_ms: p.now_ms,
    };
    let resp = rec.to_response_json(p.now_ms, false, true);
    let prev_revision = data.revision;
    data.dispatches.insert(p.dispatch_id.to_string(), rec);
    data.revision = prev_revision.saturating_add(1);
    if !within_ledger_byte_budget(data) {
        data.dispatches.remove(p.dispatch_id);
        for (k, old) in removed_for_rollback {
            data.dispatches.insert(k, old);
        }
        data.revision = prev_revision;
        return Err(dispatch_capacity_503(
            "시나리오 저장소 용량 한도를 초과했어요. 기존 원고와 실행 영수증은 보존했어요.",
        ));
    }
    Ok(json!({ "replayed": false, "receipt": resp }))
}

pub(super) fn complete_dispatch_in_ledger(
    data: &mut ScenarioNodeLedger,
    dispatch_id: &str,
    submitted: Option<&(String, String)>,
    done_ms: u64,
) -> Result<Value, ApiError> {
    if let Some(d) = data.dispatches.get_mut(dispatch_id) {
        if d.state == "submitting" {
            let prev_dispatch = d.clone();
            let prev_revision = data.revision;
            if let Some((pid, orig)) = submitted {
                d.state = "accepted".into();
                d.prompt_id = Some(pid.clone());
                d.origin = Some(orig.clone());
            } else {
                d.state = "unknown".into();
            }
            d.updated_at_ms = done_ms;
            let resp = d.to_response_json(done_ms, false, true);
            data.revision = prev_revision.saturating_add(1);
            if !within_ledger_byte_budget(data) {
                if let Some(slot) = data.dispatches.get_mut(dispatch_id) {
                    *slot = prev_dispatch;
                }
                data.revision = prev_revision;
                return Err(dispatch_capacity_503(
                    "시나리오 저장소 용량 한도를 초과해 실행 영수증을 갱신하지 못했어요.",
                ));
            }
            return Ok(resp);
        }
        return Ok(d.to_response_json(done_ms, false, true));
    }
    Ok(json!({
        "requestId": dispatch_id,
        "state": if submitted.is_some() { "accepted" } else { "unknown" },
        "promptId": submitted.map(|(p, _)| p.clone()),
        "origin": submitted.map(|(_, o)| o.clone()),
        "replayed": false,
        "receiptStored": false,
    }))
}

pub(super) fn load_project_clone(
    state: &CoreState,
    ledger: &Mutex<ScenarioNodeLedger>,
    user_id: &str,
    project_id: &str,
) -> Result<StoredScenarioProject, ApiError> {
    let val = run_ledger(state, ledger, true, |data| {
        let found = data
            .projects
            .get(user_id)
            .and_then(|m| m.get(project_id))
            .ok_or_else(|| not_found_code("SCENARIO_PROJECT_NOT_FOUND", "이 계정의 저장된 시나리오를 찾을 수 없어요."))?;
        serde_json::to_value(found).map_err(|_| invalid_input("프로젝트 직렬화 오류"))
    })?;
    serde_json::from_value(val).map_err(|_| invalid_input("프로젝트 복원 오류"))
}
