#![forbid(unsafe_code)]
//! `StudioProductionController` 제작 운영 워크스페이스(2) 및 Personal Kit(2) 엔드포인트.

use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};
use std::sync::Mutex;

use super::super::domain_store::run_ledger;
use super::super::CoreState;
use super::ledger::{CreatorStudioExtLedger, StoredPersonalKit, StoredProductionWorkspace};
use super::{
    is_opaque_id, load_work_snapshot, parse_json_body, private_no_store_json,
    require_auth_forbidden, WorkAccess,
};
use crate::crypto::{format_iso8601_utc, parse_iso8601_ms, unix_timestamp_ms};
use crate::http_types::{HttpRequest, HttpResponse};
use crate::security_middleware::{ApiError, RequestContext};

const MAX_PRODUCTION_BYTES: usize = 2_000_000;
const MAX_PERSONAL_KIT_BYTES: usize = 512_000;
const FORBIDDEN_KIT_KEYS: [&str; 10] = [
    "apikey",
    "secret",
    "password",
    "credential",
    "authorization",
    "clipboard",
    "rawprompt",
    "rawstroke",
    "documentsnapshot",
    "privatekey",
];

fn capabilities_json(access: WorkAccess) -> Value {
    json!({
        "view": access.view,
        "edit": access.edit,
        "manageLinks": access.manage_members,
        "manageRoles": access.manage_members,
        "approve": access.manage_members,
        "publish": access.manage_members,
    })
}

fn empty_production_doc(work_id: &str, title: &str, now_iso: &str) -> Value {
    let trimmed = title.trim();
    json!({
        "schemaVersion": 3,
        "revision": 0,
        "scopeKey": format!("work:{work_id}"),
        "title": if trimmed.is_empty() { "웹툰 제작 프로젝트" } else { trimmed },
        "updatedAt": now_iso,
        "tasks": [],
        "reviews": [],
        "hierarchy": [],
        "roleAssignments": [],
        "handoffs": [],
        "versions": [],
        "slides": [],
        "members": [],
        "inviteToken": Value::Null,
    })
}

fn empty_personal_kit_doc(now_iso: &str) -> Value {
    json!({
        "schemaVersion": 1,
        "updatedAt": now_iso,
        "workspaceProfiles": [],
        "quickAccess": {},
        "gestureMap": {
            "twoFingerTap": "undo",
            "threeFingerTap": "redo",
            "longPress": "eyedropper",
        },
        "penButtonMap": { "primary": "radial-menu", "eraserTip": "eraser" },
        "touchPolicy": "pen-draw-touch-pan",
        "favoriteRefs": [],
    })
}

pub(super) fn get_workspace(
    state: &CoreState,
    ledger: &Mutex<CreatorStudioExtLedger>,
    work_id: &str,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let actor = require_auth_forbidden(ctx)?;
    let work = load_work_snapshot(state, work_id, Some(actor))?
        .ok_or_else(|| ApiError::not_found("작품을 찾을 수 없어요."))?;
    if !work.access.view {
        return Err(ApiError::forbidden(
            "이 작품의 제작 운영 정보를 볼 권한이 없어요.",
        ));
    }
    let now_iso = format_iso8601_utc(unix_timestamp_ms());
    let val = run_ledger(state, ledger, true, |data| {
        if let Some(stored) = data.production_workspaces.get(work_id) {
            Ok(json!({
                "workId": work_id,
                "revision": stored.revision,
                "updatedAt": stored.updated_at,
                "capabilities": capabilities_json(work.access),
                "document": stored.document,
            }))
        } else {
            let doc = empty_production_doc(work_id, &work.title, &now_iso);
            Ok(json!({
                "workId": work_id,
                "revision": 0,
                "updatedAt": now_iso,
                "capabilities": capabilities_json(work.access),
                "document": doc,
            }))
        }
    })?;
    Ok(private_no_store_json(200, &val))
}

fn validate_production_document(work_id: &str, doc: &Value) -> Result<(), ApiError> {
    let obj = doc
        .as_object()
        .ok_or_else(|| ApiError::bad_request("제작 운영 문서 형식이 올바르지 않아요."))?;
    const ALLOWED: [&str; 14] = [
        "schemaVersion",
        "revision",
        "scopeKey",
        "title",
        "updatedAt",
        "tasks",
        "reviews",
        "hierarchy",
        "roleAssignments",
        "handoffs",
        "versions",
        "slides",
        "members",
        "inviteToken",
    ];
    if obj.keys().any(|k| !ALLOWED.contains(&k.as_str()))
        || obj.get("schemaVersion").and_then(Value::as_i64) != Some(3)
        || obj.get("inviteToken") != Some(&Value::Null)
    {
        return Err(ApiError::bad_request(
            "제작 운영 문서 필드를 확인해 주세요.",
        ));
    }
    let scope_key = obj.get("scopeKey").and_then(Value::as_str).unwrap_or("");
    if !scope_key.starts_with("work:") || !is_opaque_id(&scope_key[5..], 160) {
        return Err(ApiError::bad_request(
            "작품 제작 범위 식별자가 올바르지 않아요.",
        ));
    }
    let title = obj
        .get("title")
        .and_then(Value::as_str)
        .map(str::trim)
        .unwrap_or("");
    if title.is_empty() || title.chars().count() > 240 {
        return Err(ApiError::bad_request("제작 운영 제목을 확인해 주세요."));
    }
    if obj
        .get("updatedAt")
        .and_then(Value::as_str)
        .and_then(parse_iso8601_ms)
        .is_none()
    {
        return Err(ApiError::bad_request(
            "제작 운영 updatedAt 시각 형식을 확인해 주세요.",
        ));
    }
    let tasks = obj
        .get("tasks")
        .and_then(Value::as_array)
        .filter(|a| a.len() <= 1_000)
        .ok_or_else(|| ApiError::bad_request("tasks 배열이 필요해요."))?;
    let hierarchy = obj
        .get("hierarchy")
        .and_then(Value::as_array)
        .filter(|a| a.len() <= 2_000)
        .ok_or_else(|| ApiError::bad_request("hierarchy 배열이 필요해요."))?;
    for req_arr in [
        "reviews",
        "roleAssignments",
        "handoffs",
        "versions",
        "slides",
        "members",
    ] {
        if !obj.get(req_arr).is_some_and(Value::is_array) {
            return Err(ApiError::bad_request(
                "제작 운영 문서 배열 필드를 확인해 주세요.",
            ));
        }
    }
    let mut hier_parents: HashMap<&str, Option<&str>> = HashMap::with_capacity(hierarchy.len());
    for node in hierarchy {
        let Some(id) = node
            .get("id")
            .and_then(Value::as_str)
            .filter(|s| is_opaque_id(s, 160))
        else {
            return Err(ApiError::bad_request("계층 노드 ID를 확인해 주세요."));
        };
        let parent = node.get("parentId").and_then(Value::as_str);
        if parent == Some(id) || hier_parents.insert(id, parent).is_some() {
            return Err(ApiError::bad_request(
                "계층 노드 식별자 또는 부모가 올바르지 않아요.",
            ));
        }
    }
    for (&id, &parent_opt) in &hier_parents {
        let mut cursor = parent_opt;
        let mut seen = HashSet::from([id]);
        while let Some(p) = cursor {
            if !hier_parents.contains_key(p) || !seen.insert(p) {
                return Err(ApiError::bad_request(
                    "제작 계층에 순환 또는 누락 부모가 있어요.",
                ));
            }
            cursor = *hier_parents.get(p).unwrap_or(&None);
        }
    }
    let mut task_deps: HashMap<&str, Vec<&str>> = HashMap::with_capacity(tasks.len());
    for task in tasks {
        let Some(tid) = task
            .get("id")
            .and_then(Value::as_str)
            .filter(|s| is_opaque_id(s, 160))
        else {
            return Err(ApiError::bad_request("작업 ID를 확인해 주세요."));
        };
        if let Some(rr) = task.get("reviewRef") {
            if rr.pointer("/subject/workId").and_then(Value::as_str) != Some(work_id) {
                return Err(ApiError::new(
                    400,
                    json!({
                        "statusCode": 400,
                        "error": "Bad Request",
                        "code": "studio_production_review_reference_invalid",
                        "message": "검수 의견의 작품과 고정 버전을 확인할 수 없어요. 검수 기록을 다시 확인해 주세요.",
                    }),
                ));
            }
        }
        let deps: Vec<&str> = task
            .get("dependencyIds")
            .and_then(Value::as_array)
            .map(|arr| arr.iter().filter_map(Value::as_str).collect())
            .unwrap_or_default();
        if deps.contains(&tid) || task_deps.insert(tid, deps).is_some() {
            return Err(ApiError::bad_request(
                "작업 식별자 또는 자기 의존이 올바르지 않아요.",
            ));
        }
    }
    for &tid in task_deps.keys() {
        let mut stack = vec![tid];
        let mut visiting = HashSet::new();
        while let Some(cur) = stack.pop() {
            if !visiting.insert(cur) {
                continue;
            }
            for &dep in task_deps.get(cur).map(Vec::as_slice).unwrap_or(&[]) {
                if !task_deps.contains_key(dep) {
                    return Err(ApiError::bad_request("작업 의존 대상을 찾을 수 없어요."));
                }
                if dep == tid {
                    return Err(ApiError::bad_request(
                        "작업 의존 관계에 순환 참조가 있어요.",
                    ));
                }
                stack.push(dep);
            }
        }
    }
    if serde_json::to_vec(doc)
        .map(|b| b.len())
        .unwrap_or(usize::MAX)
        > MAX_PRODUCTION_BYTES
    {
        return Err(ApiError::bad_request(
            "제작 운영 문서가 크기 제한을 초과했어요.",
        ));
    }
    Ok(())
}

fn protected_production_operation(current: &Value, next: &Value) -> Option<&'static str> {
    if current.get("roleAssignments") != next.get("roleAssignments")
        || current.get("members") != next.get("members")
    {
        return Some("제작 역할과 팀 범위를 변경할 권한이 없어요.");
    }
    let cur_tasks: HashMap<&str, &str> = current
        .get("tasks")
        .and_then(Value::as_array)
        .map(|arr| {
            arr.iter()
                .filter_map(|t| Some((t.get("id")?.as_str()?, t.get("stage")?.as_str()?)))
                .collect()
        })
        .unwrap_or_default();
    let mut next_ids = HashSet::new();
    for t in next
        .get("tasks")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
    {
        if let (Some(id), Some(stage)) = (
            t.get("id").and_then(Value::as_str),
            t.get("stage").and_then(Value::as_str),
        ) {
            next_ids.insert(id);
            let prev = cur_tasks.get(id).copied();
            if prev == Some(stage) {
                continue;
            }
            if prev == Some("publishing") || stage == "publishing" {
                return Some("게시 준비 단계를 변경할 권한이 없어요.");
            }
            if prev == Some("approved") || stage == "approved" {
                return Some("승인 단계 또는 승인 필수 검수를 변경할 권한이 없어요.");
            }
        }
    }
    for (id, stage) in cur_tasks {
        if !next_ids.contains(id) {
            if stage == "publishing" {
                return Some("게시 준비 단계를 변경할 권한이 없어요.");
            }
            if stage == "approved" {
                return Some("승인 단계 또는 승인 필수 검수를 변경할 권한이 없어요.");
            }
        }
    }
    let cur_reviews: HashMap<&str, (bool, &str)> = current
        .get("reviews")
        .and_then(Value::as_array)
        .map(|arr| {
            arr.iter()
                .filter_map(|r| {
                    Some((
                        r.get("id")?.as_str()?,
                        (
                            r.get("approvalRequired")?.as_bool()?,
                            r.get("status")?.as_str()?,
                        ),
                    ))
                })
                .collect()
        })
        .unwrap_or_default();
    let mut next_rev_ids = HashSet::new();
    for r in next
        .get("reviews")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
    {
        if let (Some(id), Some(req), Some(st)) = (
            r.get("id").and_then(Value::as_str),
            r.get("approvalRequired").and_then(Value::as_bool),
            r.get("status").and_then(Value::as_str),
        ) {
            next_rev_ids.insert(id);
            let changed = match cur_reviews.get(id) {
                None => req && st == "resolved",
                Some(&(prev_req, prev_st)) => {
                    (prev_st != st || prev_req != req) && (prev_req || req)
                }
            };
            if changed {
                return Some("승인 단계 또는 승인 필수 검수를 변경할 권한이 없어요.");
            }
        }
    }
    if cur_reviews
        .iter()
        .any(|(id, (req, _))| *req && !next_rev_ids.contains(id))
    {
        return Some("승인 단계 또는 승인 필수 검수를 변경할 권한이 없어요.");
    }
    None
}

pub(super) fn save_workspace(
    state: &CoreState,
    ledger: &Mutex<CreatorStudioExtLedger>,
    work_id: &str,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let actor = require_auth_forbidden(ctx)?;
    let body = parse_json_body(req)?;
    let obj = body
        .as_object()
        .ok_or_else(|| ApiError::bad_request("제작 운영 저장 요청 형식이 올바르지 않아요."))?;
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
    let mut document = obj
        .get("document")
        .cloned()
        .ok_or_else(|| ApiError::bad_request("document가 필요해요."))?;
    validate_production_document(work_id, &document)?;

    let work = load_work_snapshot(state, work_id, Some(actor))?
        .ok_or_else(|| ApiError::not_found("작품을 찾을 수 없어요."))?;
    if !work.access.edit {
        return Err(ApiError::forbidden(
            "이 작품의 제작 운영 정보를 편집할 권한이 없어요.",
        ));
    }
    let now_iso = format_iso8601_utc(unix_timestamp_ms());
    let val = run_ledger(state, ledger, false, |data| {
        let cur_rev = data
            .production_workspaces
            .get(work_id)
            .map(|s| s.revision)
            .unwrap_or(0);
        if cur_rev != base_rev {
            return Err(ApiError::new(
                409,
                json!({
                    "statusCode": 409,
                    "error": "Conflict",
                    "message": "다른 장치나 팀원이 먼저 수정했어요. 최신 제작 운영 데이터를 다시 불러와 주세요.",
                    "currentRevision": cur_rev,
                }),
            ));
        }
        let next_rev = cur_rev + 1;
        if let Some(d_obj) = document.as_object_mut() {
            d_obj.insert("revision".into(), json!(next_rev));
            d_obj.insert("scopeKey".into(), json!(format!("work:{work_id}")));
            d_obj.insert("updatedAt".into(), json!(now_iso));
            d_obj.insert("inviteToken".into(), Value::Null);
        }
        let current_doc = data
            .production_workspaces
            .get(work_id)
            .map(|s| s.document.clone())
            .unwrap_or_else(|| empty_production_doc(work_id, &work.title, &now_iso));
        if !work.access.manage_members {
            if let Some(msg) = protected_production_operation(&current_doc, &document) {
                return Err(ApiError::forbidden(msg));
            }
        }
        data.production_workspaces.insert(
            work_id.to_string(),
            StoredProductionWorkspace {
                work_id: work_id.to_string(),
                revision: next_rev,
                updated_at: now_iso.clone(),
                document: document.clone(),
            },
        );
        Ok(json!({
            "workId": work_id,
            "revision": next_rev,
            "updatedAt": now_iso,
            "capabilities": capabilities_json(work.access),
            "document": document,
        }))
    })?;
    Ok(private_no_store_json(200, &val))
}

fn inspect_personal_kit_safe(val: &Value, depth: usize, entries: &mut usize) -> bool {
    if depth > 8 || *entries > 5_000 {
        return false;
    }
    match val {
        Value::Array(arr) => {
            *entries = entries.saturating_add(arr.len());
            arr.len() <= 1_000
                && *entries <= 5_000
                && arr
                    .iter()
                    .all(|item| inspect_personal_kit_safe(item, depth + 1, entries))
        }
        Value::Object(map) => {
            *entries = entries.saturating_add(map.len());
            map.len() <= 500
                && *entries <= 5_000
                && map.iter().all(|(k, v)| {
                    let norm: String = k
                        .to_ascii_lowercase()
                        .chars()
                        .filter(char::is_ascii_alphanumeric)
                        .collect();
                    !FORBIDDEN_KIT_KEYS.iter().any(|f| norm.contains(f))
                        && inspect_personal_kit_safe(v, depth + 1, entries)
                })
        }
        Value::Null | Value::Bool(_) | Value::String(_) => true,
        Value::Number(n) => n.as_f64().is_some_and(f64::is_finite),
    }
}

fn validate_personal_kit_doc(doc: &Value) -> Result<(), ApiError> {
    let obj = doc
        .as_object()
        .ok_or_else(|| ApiError::bad_request("Personal Kit 형식이 올바르지 않아요."))?;
    const ALLOWED: [&str; 8] = [
        "schemaVersion",
        "updatedAt",
        "workspaceProfiles",
        "quickAccess",
        "gestureMap",
        "penButtonMap",
        "touchPolicy",
        "favoriteRefs",
    ];
    if obj.keys().any(|k| !ALLOWED.contains(&k.as_str()))
        || obj.get("schemaVersion").and_then(Value::as_i64) != Some(1)
    {
        return Err(ApiError::bad_request("Personal Kit 필드를 확인해 주세요."));
    }
    let touch = obj.get("touchPolicy").and_then(Value::as_str).unwrap_or("");
    if !matches!(
        touch,
        "pen-draw-touch-pan" | "pen-only" | "touch-draw" | "mouse-keyboard"
    ) {
        return Err(ApiError::bad_request("touchPolicy를 확인해 주세요."));
    }
    if obj
        .get("updatedAt")
        .and_then(Value::as_str)
        .and_then(parse_iso8601_ms)
        .is_none()
        || !obj
            .get("workspaceProfiles")
            .and_then(Value::as_array)
            .is_some_and(|a| a.len() <= 20)
        || !obj.get("quickAccess").is_some_and(Value::is_object)
        || !obj.get("gestureMap").is_some_and(Value::is_object)
        || !obj.get("penButtonMap").is_some_and(Value::is_object)
    {
        return Err(ApiError::bad_request("Personal Kit 구조를 확인해 주세요."));
    }
    let favs = obj
        .get("favoriteRefs")
        .and_then(Value::as_array)
        .filter(|a| a.len() <= 2_000)
        .ok_or_else(|| ApiError::bad_request("favoriteRefs 배열을 확인해 주세요."))?;
    let mut fav_set = HashSet::with_capacity(favs.len());
    for f in favs {
        let s = f
            .as_str()
            .map(str::trim)
            .filter(|s| !s.is_empty() && s.chars().count() <= 240);
        if s.is_none_or(|v| !fav_set.insert(v)) {
            return Err(ApiError::bad_request(
                "즐겨찾기 참조를 중복 저장할 수 없어요.",
            ));
        }
    }
    let mut entries = 0usize;
    if !inspect_personal_kit_safe(doc, 0, &mut entries) {
        return Err(ApiError::bad_request(
            "Personal Kit에는 비밀정보·원고·클립보드 또는 과도하게 깊은 데이터를 저장할 수 없어요.",
        ));
    }
    if serde_json::to_vec(doc)
        .map(|b| b.len())
        .unwrap_or(usize::MAX)
        > MAX_PERSONAL_KIT_BYTES
    {
        return Err(ApiError::bad_request(
            "Personal Kit가 크기 제한을 초과했어요.",
        ));
    }
    Ok(())
}

pub(super) fn get_personal_kit(
    state: &CoreState,
    ledger: &Mutex<CreatorStudioExtLedger>,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let user_id = require_auth_forbidden(ctx)?;
    if state.storage.find_user_by_id(user_id).is_none() {
        return Err(ApiError::not_found("사용자 계정을 찾을 수 없어요."));
    }
    let now_iso = format_iso8601_utc(unix_timestamp_ms());
    let val = run_ledger(state, ledger, true, |data| {
        if let Some(stored) = data.personal_kits.get(user_id) {
            Ok(
                json!({ "revision": stored.revision, "updatedAt": stored.updated_at, "document": stored.document }),
            )
        } else {
            let doc = empty_personal_kit_doc(&now_iso);
            Ok(json!({ "revision": 0, "updatedAt": now_iso, "document": doc }))
        }
    })?;
    Ok(private_no_store_json(200, &val))
}

pub(super) fn save_personal_kit(
    state: &CoreState,
    ledger: &Mutex<CreatorStudioExtLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let user_id = require_auth_forbidden(ctx)?;
    if state.storage.find_user_by_id(user_id).is_none() {
        return Err(ApiError::not_found("사용자 계정을 찾을 수 없어요."));
    }
    let body = parse_json_body(req)?;
    let obj = body
        .as_object()
        .ok_or_else(|| ApiError::bad_request("Personal Kit 요청 형식이 올바르지 않아요."))?;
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
    let mut doc = obj
        .get("document")
        .cloned()
        .ok_or_else(|| ApiError::bad_request("document가 필요해요."))?;
    validate_personal_kit_doc(&doc)?;
    let now_iso = format_iso8601_utc(unix_timestamp_ms());
    let val = run_ledger(state, ledger, false, |data| {
        let cur_rev = data
            .personal_kits
            .get(user_id)
            .map(|k| k.revision)
            .unwrap_or(0);
        if cur_rev != base_rev {
            return Err(ApiError::new(
                409,
                json!({
                    "statusCode": 409,
                    "error": "Conflict",
                    "message": "다른 장치나 팀원이 먼저 수정했어요. 최신 제작 운영 데이터를 다시 불러와 주세요.",
                    "currentRevision": cur_rev,
                }),
            ));
        }
        let next_rev = cur_rev + 1;
        if let Some(d_obj) = doc.as_object_mut() {
            d_obj.insert("updatedAt".into(), json!(now_iso));
        }
        data.personal_kits.insert(
            user_id.to_string(),
            StoredPersonalKit {
                user_id: user_id.to_string(),
                revision: next_rev,
                updated_at: now_iso.clone(),
                document: doc.clone(),
            },
        );
        Ok(json!({ "revision": next_rev, "updatedAt": now_iso, "document": doc }))
    })?;
    Ok(private_no_store_json(200, &val))
}
