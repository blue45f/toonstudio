#![forbid(unsafe_code)]
//! 관리자 작업 보드 영역 투영·병합·추가 전용 전이 불변식·저장 봉투 파서.

use std::collections::{HashMap, HashSet};

use serde_json::{json, Value};

use crate::routes::me_validation::is_valid_uuid;
use crate::security_middleware::ApiError;

use super::validation::{
    canonical_json, parse_admin_workspace, workspace_date_ms, workspace_evidence_issues,
};

const DAY_MS: i64 = 86_400_000;
const MATERIAL_FIELDS: &[&str] = &[
    "title", "text", "kind", "value", "unit", "period", "scope", "category", "assignment",
    "sourceTitle", "sourceUrl", "sourceDate", "quote", "secondSourceTitle", "secondSourceUrl",
    "formula", "assumptions", "verificationNote", "localSha", "remoteSha", "mainSha",
    "deployedSha", "evidence", "evidenceTarget", "changeIdentity",
];
const IMMUTABLE_FIELDS: &[&str] = &[
    "id", "module", "recordType", "origin", "approvalOnly", "approvalReason",
];

pub fn create_operations_workspace() -> Value {
    json!({
        "kind": "toonstudio-admin-workspace",
        "schemaVersion": 1,
        "records": [],
        "documents": [],
        "mentor": [],
        "checklist": [],
        "approvals": [],
        "imports": [],
        "settings": { "freshnessDays": 30, "deadline": "", "deadlineSource": "" }
    })
}

pub fn project_workspace_scope(state: &Value, scope: &str) -> Value {
    let is_business = scope == "business";
    let filtered: Vec<Value> = state["records"]
        .as_array()
        .map_or(&[][..], Vec::as_slice)
        .iter()
        .filter(|r| (r["module"] == "business") == is_business)
        .cloned()
        .collect();
    let task_ids: HashSet<&str> = filtered
        .iter()
        .filter(|r| r["recordType"] == "task")
        .filter_map(|r| r["id"].as_str())
        .collect();
    let records: Vec<Value> = filtered
        .iter()
        .map(|r| {
            let mut item = r.clone();
            if !is_business {
                item["origin"] = Value::Null;
            }
            if !r["taskId"].as_str().is_some_and(|t| task_ids.contains(t)) {
                item["taskId"] = json!("");
            }
            item
        })
        .collect();
    if !is_business {
        let mut out = create_operations_workspace();
        out["records"] = Value::Array(records);
        return out;
    }
    let mut out = state.clone();
    out["records"] = Value::Array(records);
    if let Some(mentors) = out["mentor"].as_array_mut() {
        for m in mentors {
            if !m["taskId"].as_str().is_some_and(|t| task_ids.contains(t)) {
                m["taskId"] = json!("");
            }
        }
    }
    out
}

pub fn has_private_workspace_data(state: Option<&Value>) -> bool {
    let Some(st) = state else { return false };
    let has_biz_rec = st["records"]
        .as_array()
        .is_some_and(|a| a.iter().any(|r| r["module"] == "business" || !r["origin"].is_null()));
    let non_empty = |k: &str| st[k].as_array().is_some_and(|a| !a.is_empty());
    has_biz_rec
        || non_empty("documents")
        || non_empty("mentor")
        || non_empty("checklist")
        || non_empty("approvals")
        || non_empty("imports")
        || st["settings"]["freshnessDays"] != 30
        || st["settings"]["deadline"] != ""
        || st["settings"]["deadlineSource"] != ""
}

pub fn require_scoped_workspace(state: &Value, scope: &str) -> Result<(), ApiError> {
    if canonical_json(state) != canonical_json(&project_workspace_scope(state, scope)) {
        return Err(ApiError::forbidden(
            "허용된 작업 범위의 기록만 저장할 수 있어요. 비공개 원문은 별도 권한으로 확인해 주세요.",
        ));
    }
    Ok(())
}

pub fn merge_workspace_scope(
    previous: Option<&Value>,
    incoming: &Value,
    scope: &str,
) -> Result<Value, ApiError> {
    require_scoped_workspace(incoming, scope)?;
    let before = previous.cloned().unwrap_or_else(create_operations_workspace);
    let visible_before = project_workspace_scope(&before, scope);
    let originals: HashMap<&str, &Value> = before["records"]
        .as_array()
        .map_or(&[][..], Vec::as_slice)
        .iter()
        .filter_map(|r| r["id"].as_str().map(|id| (id, r)))
        .collect();
    let visible: HashMap<&str, &Value> = visible_before["records"]
        .as_array()
        .map_or(&[][..], Vec::as_slice)
        .iter()
        .filter_map(|r| r["id"].as_str().map(|id| (id, r)))
        .collect();
    let is_biz = scope == "business";
    let mut merged_scoped = Vec::new();
    for rec in incoming["records"].as_array().map_or(&[][..], Vec::as_slice) {
        let id = rec["id"].as_str().unwrap_or("");
        let mut item = rec.clone();
        if let Some(prior) = originals.get(id) {
            if (prior["module"] == "business") != is_biz {
                return Err(ApiError::forbidden("허용된 작업 범위의 기록만 저장할 수 있어요."));
            }
            if !is_biz {
                item["origin"] = prior["origin"].clone();
            }
            if let Some(proj) = visible.get(id) {
                if prior["taskId"] != proj["taskId"] && item["taskId"] == proj["taskId"] {
                    item["taskId"] = prior["taskId"].clone();
                }
            }
        }
        merged_scoped.push(item);
    }
    let mut combined: Vec<Value> = before["records"]
        .as_array()
        .map_or(&[][..], Vec::as_slice)
        .iter()
        .filter(|r| (r["module"] == "business") != is_biz)
        .cloned()
        .collect();
    combined.extend(merged_scoped);
    if !is_biz {
        let mut out = before;
        out["records"] = Value::Array(combined);
        return Ok(out);
    }
    let prior_mentor: HashMap<&str, &Value> = before["mentor"]
        .as_array()
        .map_or(&[][..], Vec::as_slice)
        .iter()
        .filter_map(|m| m["id"].as_str().map(|id| (id, m)))
        .collect();
    let vis_mentor: HashMap<&str, &Value> = visible_before["mentor"]
        .as_array()
        .map_or(&[][..], Vec::as_slice)
        .iter()
        .filter_map(|m| m["id"].as_str().map(|id| (id, m)))
        .collect();
    let mut out = incoming.clone();
    out["records"] = Value::Array(combined);
    if let Some(mentors) = out["mentor"].as_array_mut() {
        for m in mentors {
            let mid = m["id"].as_str().unwrap_or("");
            if let (Some(pm), Some(vm)) = (prior_mentor.get(mid), vis_mentor.get(mid)) {
                if pm["taskId"] != vm["taskId"] && m["taskId"] == vm["taskId"] {
                    m["taskId"] = pm["taskId"].clone();
                }
            }
        }
    }
    Ok(out)
}

fn is_record_fresh_good(rec: &Value, now_ms: i64) -> bool {
    let Some(checked) = rec["verifiedAt"].as_str().and_then(workspace_date_ms) else {
        return false;
    };
    if checked > now_ms
        || rec["factStatus"] != "확인"
        || !workspace_evidence_issues(rec, now_ms).is_empty()
    {
        return false;
    }
    let days = rec["freshnessDays"].as_i64().unwrap_or(30);
    now_ms - checked <= days * DAY_MS
}

fn array_slice<'a>(v: &'a Value, k: &str) -> &'a [Value] {
    v[k].as_array().map_or(&[][..], Vec::as_slice)
}

pub fn validate_workspace_transition(
    previous: Option<&Value>,
    incoming: &Value,
    now_ms: i64,
) -> Vec<String> {
    let mut errs = Vec::new();
    let before_map: HashMap<&str, &Value> = previous
        .and_then(|p| p["records"].as_array())
        .map_or(&[][..], Vec::as_slice)
        .iter()
        .filter_map(|r| r["id"].as_str().map(|id| (id, r)))
        .collect();
    for rec in incoming["records"].as_array().map_or(&[][..], Vec::as_slice) {
        let id = rec["id"].as_str().unwrap_or("");
        let title = rec["title"].as_str().unwrap_or(id);
        let Some(before) = before_map.get(id) else {
            if rec["factStatus"] == "확인" || rec["status"] == "최종 확인" {
                errs.push(format!(
                    "{title}: 새 기록과 가져온 기록은 미확인으로 등록한 뒤 근거를 재검증하세요."
                ));
            }
            continue;
        };
        if IMMUTABLE_FIELDS
            .iter()
            .any(|k| canonical_json(&before[k]) != canonical_json(&rec[k]))
        {
            errs.push(format!("{title}: 원문 연결과 승인 제한은 변경할 수 없어요."));
        }
        if !before["changeIdentity"]["source"].is_null()
            && canonical_json(&before["changeIdentity"]["source"])
                != canonical_json(&rec["changeIdentity"]["source"])
        {
            errs.push(format!("{title}: 보존한 원본 보드·항목 참조는 변경할 수 없어요."));
        }
        let mat_changed = MATERIAL_FIELDS
            .iter()
            .any(|k| canonical_json(&before[k]) != canonical_json(&rec[k]));
        if (before["factStatus"] == "확인" || before["status"] == "최종 확인")
            && mat_changed
            && (rec["factStatus"] != "미확인"
                || rec["verifiedAt"] != ""
                || rec["status"] == "최종 확인")
        {
            errs.push(format!("{title}: 주장·근거가 바뀌면 현재 검증을 해제해야 해요."));
        }
        if rec["status"] == "최종 확인"
            && before["status"] != "최종 확인"
            && !is_record_fresh_good(rec, now_ms)
        {
            errs.push(format!("{title}: 최신 검증 근거가 있어야 최종 확인할 수 있어요."));
        }
    }
    if let Some(prev) = previous {
        for rec in array_slice(prev, "records") {
            if !array_slice(incoming, "records").iter().any(|n| n["id"] == rec["id"]) {
                errs.push(format!(
                    "{}: 기록을 삭제할 수 없어요. 제외 사유를 기록하세요.",
                    rec["title"].as_str().unwrap_or("")
                ));
            }
        }
        for imp in array_slice(prev, "imports") {
            let c_imp = canonical_json(imp);
            if !array_slice(incoming, "imports").iter().any(|n| canonical_json(n) == c_imp) {
                errs.push("기존 가져오기 원문과 이력은 보존해야 해요.".into());
            }
        }
        for app in array_slice(prev, "approvals") {
            let after = array_slice(incoming, "approvals").iter().find(|n| n["id"] == app["id"]);
            if after.is_none_or(|a| a["type"] != app["type"] || a["status"] != "승인 대기") {
                errs.push("기존 외부 작업 승인 제한을 해제하거나 삭제할 수 없어요.".into());
            }
        }
        for m in array_slice(prev, "mentor") {
            let Some(after) = array_slice(incoming, "mentor").iter().find(|n| n["id"] == m["id"]) else {
                errs.push("기존 멘토 요청을 삭제할 수 없어요.".into());
                continue;
            };
            let changed = ["text", "taskId", "source", "location", "evidence"]
                .iter()
                .any(|k| m[k] != after[k]);
            if m["status"] == "반영 완료" && changed && after["status"] == "반영 완료" {
                errs.push(format!(
                    "{}: 요청·반영 근거가 바뀌면 반영 완료를 해제해야 해요.",
                    m["text"].as_str().unwrap_or("")
                ));
            }
        }
        for c in array_slice(prev, "checklist") {
            let Some(after) = array_slice(incoming, "checklist").iter().find(|n| n["id"] == c["id"]) else {
                errs.push("기존 제출 점검을 삭제할 수 없어요.".into());
                continue;
            };
            if c["done"] == true
                && (c["label"] != after["label"] || c["source"] != after["source"])
                && (after["done"] == true || after["verifiedAt"] != "")
            {
                errs.push(format!(
                    "{}: 점검 기준·근거가 바뀌면 완료와 검증일을 해제해야 해요.",
                    c["label"].as_str().unwrap_or("")
                ));
            }
        }
        for d in array_slice(prev, "documents") {
            let Some(after) = array_slice(incoming, "documents").iter().find(|n| n["id"] == d["id"]) else {
                errs.push(format!("{}: 문서 기록을 삭제할 수 없어요.", d["title"].as_str().unwrap_or("")));
                continue;
            };
            let candidates: Vec<Value> = array_slice(after, "history")
                .iter()
                .chain(after["submission"].is_object().then_some(&after["submission"]))
                .map(canonical_json)
                .collect();
            for snap in array_slice(d, "history")
                .iter()
                .chain(d["submission"].is_object().then_some(&d["submission"]))
            {
                if !candidates.contains(&canonical_json(snap)) {
                    errs.push(format!(
                        "{}: 고정한 제출본·변경 이력은 수정하거나 제거할 수 없어요.",
                        d["title"].as_str().unwrap_or("")
                    ));
                }
            }
        }
    }
    let mut seen = HashSet::new();
    errs.retain(|e| seen.insert(e.clone()));
    errs.truncate(100);
    errs
}

pub fn parse_save_envelope(
    body: &Value,
    now_ms: i64,
) -> Result<(u64, String, String, bool, Value), ApiError> {
    let invalid = |errors: Vec<String>| {
        ApiError::new(
            400,
            json!({
                "statusCode": 400,
                "error": "Bad Request",
                "code": "admin_workspace_invalid",
                "message": "작업 보드의 형식·근거·실행 제한을 확인해 주세요.",
                "errors": errors.into_iter().take(20).collect::<Vec<_>>(),
            }),
        )
    };
    let Some(obj) = body.as_object() else {
        return Err(invalid(vec!["저장 요청 객체가 필요해요.".into()]));
    };
    if obj.keys().any(|k| {
        !matches!(
            k.as_str(),
            "expectedRevision" | "mutationId" | "state" | "scope" | "claimBusinessOwnership"
        )
    }) {
        return Err(invalid(vec!["저장 요청에 허용되지 않은 필드가 있어요.".into()]));
    }
    let scope = match obj.get("scope") {
        None => "operations".to_string(),
        Some(Value::String(s)) if matches!(s.as_str(), "operations" | "business") => s.clone(),
        _ => return Err(invalid(vec!["저장 범위와 비공개 자료 소유권 요청을 확인해 주세요.".into()])),
    };
    let claim = match obj.get("claimBusinessOwnership") {
        None => false,
        Some(Value::Bool(b)) => *b,
        _ => return Err(invalid(vec!["저장 범위와 비공개 자료 소유권 요청을 확인해 주세요.".into()])),
    };
    if claim && scope != "business" {
        return Err(invalid(vec!["저장 범위와 비공개 자료 소유권 요청을 확인해 주세요.".into()]));
    }
    let Some(state) = obj.get("state") else {
        return Err(invalid(vec!["workspace: 일반 JSON 객체가 필요해요.".into()]));
    };
    if let Err(errs) = parse_admin_workspace(state, now_ms) {
        return Err(invalid(errs));
    }
    let Some(expected) = obj.get("expectedRevision").and_then(Value::as_u64).filter(|&n| n <= 2_147_483_647) else {
        return Err(invalid(vec!["저장 revision과 UUID mutationId가 필요해요.".into()]));
    };
    let Some(mutation_id) = obj.get("mutationId").and_then(Value::as_str).filter(|s| is_valid_uuid(s)) else {
        return Err(invalid(vec!["저장 revision과 UUID mutationId가 필요해요.".into()]));
    };
    Ok((expected, mutation_id.to_string(), scope, claim, state.clone()))
}
