#![forbid(unsafe_code)]
//! `CreatorRoleWorkspaceController` 4개 엔드포인트 (직무 워크스페이스 조회/저장, 공개 프로필 일괄 조회, 창작자 디렉터리).

use serde_json::{json, Value};
use std::collections::HashSet;
use std::sync::Mutex;

use super::super::domain_store::run_ledger;
use super::super::CoreState;
use super::ledger::{CreatorStudioExtLedger, StoredRoleWorkspace};
use super::{
    has_control_chars, is_opaque_id, parse_json_body, private_no_store_json, require_auth_forbidden,
};
use crate::crypto::{format_iso8601_utc, unix_timestamp_ms};
use crate::http_types::{HttpRequest, HttpResponse};
use crate::security_middleware::{ApiError, RequestContext};
use crate::storage_types::UserRecord;

const ROLE_IDS: [&str; 25] = [
    "creator",
    "story",
    "adaptation",
    "associate-writer",
    "planner",
    "storyboard",
    "associate-artist",
    "line-art",
    "background",
    "color",
    "lettering",
    "character",
    "three-d",
    "educator",
    "assistant",
    "line-assistant",
    "flat-color-assistant",
    "shading-assistant",
    "background-assistant",
    "effect-assistant",
    "lettering-assistant",
    "editor",
    "producer",
    "localization",
    "reviewer",
];
const SPECIALTY_IDS: [&str; 28] = [
    "world-building",
    "plot",
    "dialogue",
    "adaptation",
    "episode-planning",
    "storyboard",
    "scroll-direction",
    "composition",
    "character-design",
    "line-art",
    "inking",
    "background-2d",
    "background-3d",
    "prop-design",
    "flat-color",
    "rendering",
    "effects",
    "retouching",
    "lettering",
    "balloon",
    "sound-effects",
    "production-schedule",
    "budget",
    "quality-control",
    "editing",
    "proofing",
    "localization",
    "file-cleanup",
];
const COLLAB_STATUSES: [&str; 3] = ["available", "limited", "unavailable"];

pub(super) fn is_role_project_key(key: &str) -> bool {
    if key == "global" || key == "draft" {
        return true;
    }
    if key.len() > 170 {
        return false;
    }
    let Some((kind, id)) = key.split_once(':') else {
        return false;
    };
    matches!(kind, "work" | "remix" | "project")
        && !id.is_empty()
        && id == id.trim()
        && id != "."
        && id != ".."
        && !id.contains('\\')
        && !has_control_chars(id)
}

pub(super) fn default_role_workspace_doc(profile: Option<&Value>) -> Value {
    let active_role = profile
        .and_then(|p| p.get("activeRole").or_else(|| p.get("primaryRole")))
        .and_then(Value::as_str)
        .filter(|r| ROLE_IDS.contains(r));
    let role_vis = profile
        .and_then(|p| p.get("roleVisibility"))
        .and_then(Value::as_bool)
        .unwrap_or(false);
    json!({
        "version": 1,
        "activeRole": active_role,
        "detailedLens": Value::Null,
        "workspacePreset": Value::Null,
        "notificationPreset": "balanced",
        "notificationOverrides": {},
        "usageGoals": [],
        "accountContext": "individual",
        "workspaceMode": "creator",
        "collaborationMode": "solo",
        "capacity": {
            "weeklyCapacityHours": Value::Null,
            "currentAssignedHours": 0,
            "concurrentTaskLimit": Value::Null,
            "unavailableUntil": Value::Null,
        },
        "visibility": {
            "roles": role_vis,
            "specialties": false,
            "experienceLevel": false,
            "collaborationStatus": false,
        },
        "customRoleLabel": Value::Null,
        "onboardingComplete": false,
        "checklistStates": {},
    })
}

pub(super) fn validate_role_workspace_doc(doc: &Value) -> Result<Value, ApiError> {
    let obj = doc
        .as_object()
        .ok_or_else(|| ApiError::bad_request("직무 워크스페이스 문서 형식이 올바르지 않아요."))?;
    const ALLOWED: [&str; 15] = [
        "version",
        "activeRole",
        "detailedLens",
        "workspacePreset",
        "notificationPreset",
        "notificationOverrides",
        "usageGoals",
        "accountContext",
        "workspaceMode",
        "collaborationMode",
        "capacity",
        "visibility",
        "customRoleLabel",
        "onboardingComplete",
        "checklistStates",
    ];
    if obj.keys().any(|k| !ALLOWED.contains(&k.as_str()))
        || obj.get("version").and_then(Value::as_i64) != Some(1)
    {
        return Err(ApiError::bad_request(
            "직무 워크스페이스 필드를 확인해 주세요.",
        ));
    }
    if let Some(ar) = obj.get("activeRole").and_then(Value::as_str) {
        if !ROLE_IDS.contains(&ar) {
            return Err(ApiError::bad_request("유효하지 않은 activeRole이에요."));
        }
    }
    let notif = obj
        .get("notificationPreset")
        .and_then(Value::as_str)
        .unwrap_or("");
    if !matches!(notif, "focused" | "balanced" | "all" | "muted") {
        return Err(ApiError::bad_request("notificationPreset을 확인해 주세요."));
    }
    let vis = obj
        .get("visibility")
        .and_then(Value::as_object)
        .ok_or_else(|| ApiError::bad_request("visibility 객체가 필요해요."))?;
    for k in [
        "roles",
        "specialties",
        "experienceLevel",
        "collaborationStatus",
    ] {
        if !vis.get(k).is_some_and(Value::is_boolean) {
            return Err(ApiError::bad_request(
                "visibility 항목은 불리언이어야 해요.",
            ));
        }
    }
    let cap = obj
        .get("capacity")
        .and_then(Value::as_object)
        .ok_or_else(|| ApiError::bad_request("capacity 객체가 필요해요."))?;
    if !cap
        .get("currentAssignedHours")
        .and_then(Value::as_f64)
        .is_some_and(|v| v.is_finite() && (0.0..=2_000.0).contains(&v))
    {
        return Err(ApiError::bad_request(
            "capacity.currentAssignedHours를 확인해 주세요.",
        ));
    }
    if let Some(cl) = obj.get("checklistStates").and_then(Value::as_object) {
        if cl.len() > 96 || cl.values().any(|v| !v.is_boolean()) {
            return Err(ApiError::bad_request(
                "체크리스트 상태는 96개 이하 불리언이어야 해요.",
            ));
        }
    } else {
        return Err(ApiError::bad_request("checklistStates 객체가 필요해요."));
    }
    if !obj.get("onboardingComplete").is_some_and(Value::is_boolean) {
        return Err(ApiError::bad_request(
            "onboardingComplete 불리언이 필요해요.",
        ));
    }
    let mut normalized = obj.clone();
    normalized
        .entry("accountContext")
        .or_insert_with(|| json!("individual"));
    normalized
        .entry("workspaceMode")
        .or_insert_with(|| json!("creator"));
    normalized
        .entry("collaborationMode")
        .or_insert_with(|| json!("solo"));
    Ok(Value::Object(normalized))
}

pub(super) fn get_role_workspace(
    state: &CoreState,
    ledger: &Mutex<CreatorStudioExtLedger>,
    project_key: &str,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let user_id = require_auth_forbidden(ctx)?;
    if !is_role_project_key(project_key) {
        return Err(ApiError::bad_request("지원하지 않는 프로젝트 범위예요."));
    }
    let profile = state
        .storage
        .find_user_by_id(user_id)
        .filter(|u| u.status == "active")
        .and_then(|u| u.creator_role_profile);
    let val = run_ledger(state, ledger, true, |data| {
        if let Some(rec) = data
            .role_workspaces
            .get(user_id)
            .and_then(|m| m.get(project_key))
        {
            Ok(json!({
                "projectKey": rec.project_key,
                "revision": rec.revision,
                "document": rec.document,
                "updatedAt": rec.updated_at,
            }))
        } else {
            Ok(json!({
                "projectKey": project_key,
                "revision": 0,
                "document": default_role_workspace_doc(profile.as_ref()),
                "updatedAt": Value::Null,
            }))
        }
    })?;
    Ok(private_no_store_json(200, &val))
}

pub(super) fn save_role_workspace(
    state: &CoreState,
    ledger: &Mutex<CreatorStudioExtLedger>,
    project_key: &str,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let user_id = require_auth_forbidden(ctx)?;
    if !is_role_project_key(project_key) {
        return Err(ApiError::bad_request("지원하지 않는 프로젝트 범위예요."));
    }
    let parsed = parse_json_body(req)?;
    let obj = parsed
        .as_object()
        .ok_or_else(|| ApiError::bad_request("직무 설정 저장 형식을 확인해 주세요."))?;
    if obj
        .keys()
        .any(|k| !matches!(k.as_str(), "baseRevision" | "document"))
    {
        return Err(ApiError::bad_request(
            "허용되지 않은 필드가 포함되어 있어요.",
        ));
    }
    let base_rev = obj
        .get("baseRevision")
        .and_then(Value::as_i64)
        .filter(|&r| (0..=i32::MAX as i64).contains(&r))
        .ok_or_else(|| ApiError::bad_request("baseRevision을 확인해 주세요."))?;
    let doc = validate_role_workspace_doc(
        obj.get("document")
            .ok_or_else(|| ApiError::bad_request("document가 필요해요."))?,
    )?;
    let now_iso = format_iso8601_utc(unix_timestamp_ms());
    let val = run_ledger(state, ledger, false, |data| {
        let map = data.role_workspaces.entry(user_id.to_string()).or_default();
        let cur_rev = map.get(project_key).map(|r| r.revision).unwrap_or(0);
        if cur_rev != base_rev {
            let latest = map.get(project_key).map(|r| {
                json!({
                    "projectKey": r.project_key,
                    "revision": r.revision,
                    "document": r.document,
                    "updatedAt": r.updated_at,
                })
            });
            return Err(ApiError::new(
                409,
                json!({
                    "statusCode": 409,
                    "error": "Conflict",
                    "message": "다른 화면에서 직무 작업 설정이 먼저 변경됐어요.",
                    "latest": latest,
                }),
            ));
        }
        let rec = StoredRoleWorkspace {
            project_key: project_key.to_string(),
            revision: cur_rev + 1,
            document: doc.clone(),
            updated_at: now_iso.clone(),
        };
        map.insert(project_key.to_string(), rec.clone());
        Ok(json!({
            "projectKey": rec.project_key,
            "revision": rec.revision,
            "document": rec.document,
            "updatedAt": rec.updated_at,
        }))
    })?;
    Ok(private_no_store_json(200, &val))
}

fn project_public_candidate(user: &UserRecord, global_pref: Option<&Value>) -> Option<Value> {
    if user.status != "active" {
        return None;
    }
    let profile = user.creator_role_profile.as_ref()?.as_object()?;
    let primary_role = profile.get("primaryRole").and_then(Value::as_str)?;
    if !ROLE_IDS.contains(&primary_role) {
        return None;
    }
    let vis_roles = global_pref
        .and_then(|d| d.pointer("/visibility/roles"))
        .and_then(Value::as_bool)
        .or_else(|| profile.get("roleVisibility").and_then(Value::as_bool))
        .unwrap_or(false);
    if !vis_roles {
        return None;
    }
    let vis_spec = global_pref
        .and_then(|d| d.pointer("/visibility/specialties"))
        .and_then(Value::as_bool)
        .unwrap_or(false);
    let vis_exp = global_pref
        .and_then(|d| d.pointer("/visibility/experienceLevel"))
        .and_then(Value::as_bool)
        .unwrap_or(false);
    let vis_collab = global_pref
        .and_then(|d| d.pointer("/visibility/collaborationStatus"))
        .and_then(Value::as_bool)
        .unwrap_or(false);
    let name = user
        .name
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("익명 창작자");
    let custom_label = global_pref
        .and_then(|d| d.get("customRoleLabel"))
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| s.chars().take(48).collect::<String>());
    Some(json!({
        "userId": user.id,
        "name": name,
        "roleProfile": {
            "version": 2,
            "primaryRole": primary_role,
            "secondaryRoles": profile.get("secondaryRoles").cloned().unwrap_or_else(|| json!([])),
            "specialties": if vis_spec { profile.get("specialties").cloned().unwrap_or_else(|| json!([])) } else { json!([]) },
            "experienceLevel": if vis_exp { profile.get("experienceLevel").cloned().unwrap_or(Value::Null) } else { Value::Null },
            "collaborationStatus": if vis_collab { profile.get("collaborationStatus").cloned().unwrap_or(Value::Null) } else { Value::Null },
            "roleAliases": [],
        },
        "capacity": Value::Null,
        "customRoleLabel": custom_label,
    }))
}

pub(super) fn batch_role_profiles(
    state: &CoreState,
    ledger: &Mutex<CreatorStudioExtLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let _actor = require_auth_forbidden(ctx)?;
    let parsed = parse_json_body(req)?;
    let obj = parsed
        .as_object()
        .ok_or_else(|| ApiError::bad_request("요청 형식이 올바르지 않아요."))?;
    if obj.keys().any(|k| k != "userIds") {
        return Err(ApiError::bad_request(
            "허용되지 않은 필드가 포함되어 있어요.",
        ));
    }
    let raw_ids = obj
        .get("userIds")
        .and_then(Value::as_array)
        .filter(|a| !a.is_empty() && a.len() <= 100)
        .ok_or_else(|| ApiError::bad_request("userIds는 1..=100개여야 해요."))?;
    let mut seen = HashSet::with_capacity(raw_ids.len());
    let mut user_ids = Vec::with_capacity(raw_ids.len());
    for item in raw_ids {
        let uid = item
            .as_str()
            .filter(|s| is_opaque_id(s, 160))
            .ok_or_else(|| ApiError::bad_request("userId 형식을 확인해 주세요."))?;
        if !seen.insert(uid) {
            return Err(ApiError::bad_request("userIds에 중복이 있어요."));
        }
        user_ids.push(uid.to_string());
    }
    let users: Vec<UserRecord> = user_ids
        .iter()
        .filter_map(|uid| state.storage.find_user_by_id(uid))
        .collect();
    let val = run_ledger(state, ledger, true, |data| {
        let mut items: Vec<Value> = users
            .iter()
            .filter_map(|u| {
                let pref = data
                    .role_workspaces
                    .get(&u.id)
                    .and_then(|m| m.get("global"))
                    .map(|r| &r.document);
                project_public_candidate(u, pref)
            })
            .collect();
        items.sort_by(|a, b| {
            a["name"]
                .as_str()
                .cmp(&b["name"].as_str())
                .then_with(|| a["userId"].as_str().cmp(&b["userId"].as_str()))
        });
        Ok(json!({ "items": items }))
    })?;
    Ok(private_no_store_json(201, &val))
}

pub(super) fn role_directory(
    state: &CoreState,
    ledger: &Mutex<CreatorStudioExtLedger>,
    req: &HttpRequest,
) -> Result<HttpResponse, ApiError> {
    let role_filter = req
        .query_first("role")
        .map(str::trim)
        .filter(|s| !s.is_empty());
    if let Some(r) = role_filter {
        if !ROLE_IDS.contains(&r) {
            return Err(ApiError::bad_request("유효하지 않은 role 필터예요."));
        }
    }
    let spec_filter = req
        .query_first("specialty")
        .map(str::trim)
        .filter(|s| !s.is_empty());
    if let Some(s) = spec_filter {
        if !SPECIALTY_IDS.contains(&s) {
            return Err(ApiError::bad_request("유효하지 않은 specialty 필터예요."));
        }
    }
    let status_filter = req
        .query_first("collaborationStatus")
        .map(str::trim)
        .filter(|s| !s.is_empty());
    if let Some(st) = status_filter {
        if !COLLAB_STATUSES.contains(&st) {
            return Err(ApiError::bad_request(
                "유효하지 않은 collaborationStatus 필터예요.",
            ));
        }
    }
    let q_filter = req
        .query_first("q")
        .map(str::trim)
        .filter(|s| !s.is_empty());
    if let Some(q) = q_filter {
        if q.chars().count() > 80 {
            return Err(ApiError::bad_request("검색어는 80자 이하여야 해요."));
        }
    }
    let limit: usize = req
        .query_first("limit")
        .map(|s| {
            s.parse::<usize>()
                .map_err(|_| ApiError::bad_request("limit이 올바르지 않아요."))
        })
        .transpose()?
        .unwrap_or(12);
    let offset: usize = req
        .query_first("offset")
        .map(|s| {
            s.parse::<usize>()
                .map_err(|_| ApiError::bad_request("offset이 올바르지 않아요."))
        })
        .transpose()?
        .unwrap_or(0);
    if !(1..=50).contains(&limit) || offset > 100_000 {
        return Err(ApiError::bad_request("페이지네이션 범위를 확인해 주세요."));
    }
    let known_uids_val = run_ledger(state, ledger, true, |data| {
        let ids: Vec<String> = data.role_workspaces.keys().cloned().collect();
        Ok(serde_json::to_value(ids).unwrap_or_else(|_| json!([])))
    })?;
    let known_uids: Vec<String> = serde_json::from_value(known_uids_val).unwrap_or_default();
    let users: Vec<UserRecord> = known_uids
        .iter()
        .filter_map(|uid| state.storage.find_user_by_id(uid))
        .collect();
    let val = run_ledger(state, ledger, true, |data| {
        let mut items: Vec<Value> = users
            .iter()
            .filter_map(|u| {
                let pref = data
                    .role_workspaces
                    .get(&u.id)
                    .and_then(|m| m.get("global"))
                    .map(|r| &r.document);
                project_public_candidate(u, pref)
            })
            .filter(|c| {
                if let Some(rf) = role_filter {
                    let prim = c
                        .pointer("/roleProfile/primaryRole")
                        .and_then(Value::as_str);
                    let in_sec = c
                        .pointer("/roleProfile/secondaryRoles")
                        .and_then(Value::as_array)
                        .is_some_and(|a| a.iter().any(|v| v.as_str() == Some(rf)));
                    if prim != Some(rf) && !in_sec {
                        return false;
                    }
                }
                if let Some(sf) = spec_filter {
                    if !c
                        .pointer("/roleProfile/specialties")
                        .and_then(Value::as_array)
                        .is_some_and(|a| a.iter().any(|v| v.as_str() == Some(sf)))
                    {
                        return false;
                    }
                }
                if let Some(stf) = status_filter {
                    if c.pointer("/roleProfile/collaborationStatus")
                        .and_then(Value::as_str)
                        != Some(stf)
                    {
                        return false;
                    }
                }
                if let Some(qf) = q_filter {
                    let q_low = qf.to_lowercase();
                    let name_hit = c["name"]
                        .as_str()
                        .is_some_and(|n| n.to_lowercase().contains(&q_low));
                    let label_hit = c["customRoleLabel"]
                        .as_str()
                        .is_some_and(|l| l.to_lowercase().contains(&q_low));
                    if !name_hit && !label_hit {
                        return false;
                    }
                }
                true
            })
            .collect();
        let rank = |v: &Value| match v
            .pointer("/roleProfile/collaborationStatus")
            .and_then(Value::as_str)
        {
            Some("available") => 0u8,
            Some("limited") => 1u8,
            _ => 2u8,
        };
        items.sort_by(|a, b| {
            rank(a)
                .cmp(&rank(b))
                .then_with(|| a["name"].as_str().cmp(&b["name"].as_str()))
                .then_with(|| a["userId"].as_str().cmp(&b["userId"].as_str()))
        });
        let total = items.len();
        let page: Vec<Value> = items.into_iter().skip(offset).take(limit).collect();
        Ok(json!({ "items": page, "total": total, "limit": limit, "offset": offset }))
    })?;
    let mut res = HttpResponse::json(200, &val);
    res.set_header(
        "Cache-Control",
        "public, max-age=60, stale-while-revalidate=300",
    );
    Ok(res)
}
