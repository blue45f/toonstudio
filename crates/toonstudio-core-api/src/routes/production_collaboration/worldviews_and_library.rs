#![forbid(unsafe_code)]
//! 조직 세계관 및 공용 라이브러리(`OrgWorldviewController`, 9개 HTTP 라우트: 세계관 6 + 공용 라이브러리 3).

use std::collections::BTreeMap;
use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};

use super::ledger::{
    canonical_digest, no_store_json, now_ms, require_identity, resolve_production_actor,
    OrgWorldviewRecord, ProductionCollaborationLedger, SharedLibraryItemRecord,
    WorldviewChangeRecord, WorldviewCharacterRecord, WorldviewWorkLinkRecord,
};
use super::organizations::{
    check_uuid, check_ver, parse_strict_json, quota_err, save_receipt, trim_bounded,
    user_display_name,
};
use crate::crypto::{format_iso8601_utc, parse_iso8601_ms, random_uuid_v4};
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::routes::domain_store::run_ledger;
use crate::routes::CoreState;
use crate::security_middleware::{ApiError, RequestContext};

const LIMIT_WORLDVIEWS_PER_ORG: usize = 10;
const LIMIT_CHARS_PER_WORLDVIEW: usize = 100;
const LIMIT_LINKS_PER_WORLDVIEW: usize = 50;
const LIMIT_TEAM_LIB_ITEMS: usize = 1_000;
const LIMIT_ORG_LIB_ITEMS: usize = 5_000;
const BAD_REQ: &str = "요청 형식이 올바르지 않습니다.";

pub(crate) fn handle(
    state: &CoreState,
    ledger: &Mutex<ProductionCollaborationLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    segs: &[&str],
) -> Result<Option<HttpResponse>, ApiError> {
    if segs.is_empty() { return Ok(None); }
    if segs[0].eq_ignore_ascii_case("shared-library") {
        return match (&req.method, segs.len()) {
            (HttpMethod::Get | HttpMethod::Head, 1) => list_shared_library(state, ledger, req, ctx).map(Some),
            (HttpMethod::Post, 1) => create_shared_library(state, ledger, req, ctx).map(Some),
            (HttpMethod::Post, 2) if segs[1].eq_ignore_ascii_case("commands") => command_shared_library(state, ledger, req, ctx).map(Some),
            _ => Ok(None),
        };
    }
    if segs.len() == 3 && segs[0].eq_ignore_ascii_case("works")
        && segs[2].eq_ignore_ascii_case("worldviews")
        && matches!(req.method, HttpMethod::Get | HttpMethod::Head)
    {
        return list_worldviews_by_work(state, ledger, ctx, &require_identity(segs[1], "workId")?).map(Some);
    }
    if segs.len() >= 3 && segs[0].eq_ignore_ascii_case("organizations") && segs[2].eq_ignore_ascii_case("worldviews") {
        let org_id = require_identity(segs[1], "organizationId")?;
        return match (&req.method, segs.len()) {
            (HttpMethod::Get | HttpMethod::Head, 3) => list_worldviews(state, ledger, ctx, &org_id).map(Some),
            (HttpMethod::Post, 3) => create_worldview(state, ledger, req, ctx, &org_id).map(Some),
            (HttpMethod::Get | HttpMethod::Head, 4) => {
                worldview_detail(state, ledger, ctx, &org_id, &require_identity(segs[3], "worldviewId")?).map(Some)
            }
            (HttpMethod::Post, 5) if segs[4].eq_ignore_ascii_case("commands") => {
                worldview_command(state, ledger, req, ctx, &org_id, &require_identity(segs[3], "worldviewId")?).map(Some)
            }
            (HttpMethod::Get | HttpMethod::Head, 5) if segs[4].eq_ignore_ascii_case("changes") => {
                worldview_changes(state, ledger, req, ctx, &org_id, &require_identity(segs[3], "worldviewId")?).map(Some)
            }
            _ => Ok(None),
        };
    }
    Ok(None)
}

fn wv_quota(resource: &str, current: usize, limit: usize) -> ApiError {
    quota_err(resource, current, limit, "이용 한도에 도달했습니다. 사용 중인 항목을 정리한 뒤 다시 시도해주세요.")
}

fn org_role_perm(role: &str) -> Option<&'static str> {
    match role { "owner" | "admin" => Some("approve"), "manager" => Some("edit"), "member" => Some("read"), _ => None }
}

fn perm_rank(perm: &str) -> u8 { match perm { "approve" => 2, "edit" => 1, _ => 0 } }
fn normalize_perm(perm: &str) -> Option<&'static str> { match perm { "read" => Some("read"), "edit" => Some("edit"), "approve" => Some("approve"), _ => None } }
fn perm_at_least(have: Option<&str>, need: &str) -> bool { have.is_some_and(|h| perm_rank(h) >= perm_rank(need)) }

fn resolve_worldview_permission(org_role: Option<&str>, work_perm: Option<&str>) -> Option<&'static str> {
    match (org_role.and_then(org_role_perm), work_perm.and_then(normalize_perm)) {
        (None, None) => None,
        (Some(a), None) => Some(a),
        (None, Some(b)) => Some(b),
        (Some(a), Some(b)) => Some(if perm_rank(a) >= perm_rank(b) { a } else { b }),
    }
}

fn owned_work_perm(state: &CoreState, data: &ProductionCollaborationLedger, actor_id: &str, wv_id: &str) -> Option<&'static str> {
    let links = data.worldview_links.get(wv_id)?;
    let guard = state.creator_studio.inner.read().ok()?;
    let mut best: Option<&'static str> = None;
    for link in links {
        if guard.works.get(&link.work_id).is_some_and(|w| w.author_id == actor_id) {
            if let Some(p) = normalize_perm(&link.permission) {
                if best.is_none_or(|b| perm_rank(p) > perm_rank(b)) { best = Some(p); }
            }
        }
    }
    best
}

fn worldview_json(wv: &OrgWorldviewRecord) -> Value {
    json!({
        "id": wv.id, "organizationId": wv.organization_id, "title": wv.title, "summary": wv.summary,
        "revision": wv.revision, "createdBy": wv.created_by, "createdAt": wv.created_at, "updatedAt": wv.updated_at,
    })
}

fn change_list_json(state: &CoreState, data: &ProductionCollaborationLedger, wv_id: &str, since_ms: Option<i64>, limit: usize) -> Vec<Value> {
    let mut rows: Vec<(usize, &WorldviewChangeRecord)> = data.worldview_changes.get(wv_id)
        .map(|l| l.iter().enumerate().filter(|(_, c)| since_ms.is_none_or(|s| parse_iso8601_ms(&c.created_at).is_some_and(|t| t > s))).collect())
        .unwrap_or_default();
    rows.sort_by(|(ia, a), (ib, b)| b.created_at.cmp(&a.created_at).then_with(|| ib.cmp(ia)));
    rows.truncate(limit);
    rows.into_iter().map(|(_, c)| json!({
        "id": c.id, "worldviewId": c.worldview_id, "actorUserId": c.actor_user_id,
        "actorName": user_display_name(state, &c.actor_user_id), "action": c.action, "summary": c.summary,
        "approvedBy": c.approved_by, "approvedAt": c.approved_at, "createdAt": c.created_at,
    })).collect()
}

fn append_change(data: &mut ProductionCollaborationLedger, wv_id: &str, actor_id: &str, action: &str, summary: String, now_iso: &str) -> String {
    let id = format!("chg_{}", random_uuid_v4());
    data.worldview_changes.entry(wv_id.to_string()).or_default().push(WorldviewChangeRecord {
        id: id.clone(), worldview_id: wv_id.to_string(), actor_user_id: actor_id.to_string(),
        action: action.to_string(), summary, payload: crate::http_types::json_empty_object(),
        approved_by: None, approved_at: None, created_at: now_iso.to_string(),
    });
    id
}

fn check_wv_receipt(
    data: &ProductionCollaborationLedger,
    actor_id: &str,
    mutation_id: &str,
    canonical: &Value,
    require_org_member: bool,
) -> Result<Option<Value>, ApiError> {
    let Some(receipt) = data.org_receipts.get(&format!("{actor_id}:{mutation_id}")) else { return Ok(None); };
    if require_org_member {
        let receipt_org = receipt.response.get("organizationId").and_then(Value::as_str).unwrap_or("");
        if !data.org_members.contains_key(&format!("{receipt_org}:{actor_id}")) {
            return Err(ApiError::not_found("접근 가능한 조직이 없습니다."));
        }
    }
    if receipt.request_digest != canonical_digest(canonical) {
        return Err(ApiError::conflict("idempotency_key_reuse", "같은 요청 ID의 내용이 다릅니다.", None));
    }
    Ok(Some(receipt.response.clone()))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct CreateWorldviewBody { mutation_id: String, title: String, #[serde(default)] summary: String }

#[derive(Deserialize, Serialize)]
#[serde(tag = "type", rename_all = "kebab-case", deny_unknown_fields)]
enum WvCmd {
    #[serde(rename_all = "camelCase")]
    UpdateWorldview { mutation_id: String, expected_revision: i64, title: String, #[serde(default)] summary: String },
    #[serde(rename_all = "camelCase")]
    AddCharacter {
        mutation_id: String, expected_revision: i64, name: String,
        #[serde(default)] role_title: String, #[serde(default)] faction: String, #[serde(default)] description: String,
    },
    #[serde(rename_all = "camelCase")]
    UpdateCharacter {
        mutation_id: String, expected_revision: i64, character_id: String, name: String,
        #[serde(default)] role_title: String, #[serde(default)] faction: String, #[serde(default)] description: String,
    },
    #[serde(rename_all = "camelCase")]
    RemoveCharacter { mutation_id: String, expected_revision: i64, character_id: String },
    #[serde(rename_all = "camelCase")]
    LinkWork { mutation_id: String, expected_revision: i64, work_id: String, permission: String },
    #[serde(rename_all = "camelCase")]
    UnlinkWork { mutation_id: String, expected_revision: i64, work_id: String },
    #[serde(rename_all = "camelCase")]
    SetWorkPermission { mutation_id: String, expected_revision: i64, work_id: String, permission: String },
    #[serde(rename_all = "camelCase")]
    ApproveChange { mutation_id: String, expected_revision: i64, change_id: String },
}

fn normalize_wv_cmd(mut cmd: WvCmd) -> Result<(String, i64, WvCmd), ApiError> {
    let (mid, rev) = match &mut cmd {
        WvCmd::UpdateWorldview { mutation_id, expected_revision, title, summary } => {
            let v = check_ver(mutation_id, expected_revision, BAD_REQ)?;
            *title = trim_bounded(title, 1, 60, BAD_REQ)?;
            *summary = trim_bounded(summary, 0, 1000, BAD_REQ)?;
            v
        }
        WvCmd::AddCharacter { mutation_id, expected_revision, name, role_title, faction, description } => {
            let v = check_ver(mutation_id, expected_revision, BAD_REQ)?;
            *name = trim_bounded(name, 1, 60, BAD_REQ)?;
            *role_title = trim_bounded(role_title, 0, 60, BAD_REQ)?;
            *faction = trim_bounded(faction, 0, 60, BAD_REQ)?;
            *description = trim_bounded(description, 0, 2000, BAD_REQ)?;
            v
        }
        WvCmd::UpdateCharacter { mutation_id, expected_revision, character_id, name, role_title, faction, description } => {
            let v = check_ver(mutation_id, expected_revision, BAD_REQ)?;
            *character_id = require_identity(character_id, "characterId")?;
            *name = trim_bounded(name, 1, 60, BAD_REQ)?;
            *role_title = trim_bounded(role_title, 0, 60, BAD_REQ)?;
            *faction = trim_bounded(faction, 0, 60, BAD_REQ)?;
            *description = trim_bounded(description, 0, 2000, BAD_REQ)?;
            v
        }
        WvCmd::RemoveCharacter { mutation_id, expected_revision, character_id } => {
            let v = check_ver(mutation_id, expected_revision, BAD_REQ)?;
            *character_id = require_identity(character_id, "characterId")?;
            v
        }
        WvCmd::LinkWork { mutation_id, expected_revision, work_id, permission }
        | WvCmd::SetWorkPermission { mutation_id, expected_revision, work_id, permission } => {
            let v = check_ver(mutation_id, expected_revision, BAD_REQ)?;
            *work_id = require_identity(work_id, "workId")?;
            *permission = normalize_perm(permission).ok_or_else(|| ApiError::bad_request(BAD_REQ))?.into();
            v
        }
        WvCmd::UnlinkWork { mutation_id, expected_revision, work_id } => {
            let v = check_ver(mutation_id, expected_revision, BAD_REQ)?;
            *work_id = require_identity(work_id, "workId")?;
            v
        }
        WvCmd::ApproveChange { mutation_id, expected_revision, change_id } => {
            let v = check_ver(mutation_id, expected_revision, BAD_REQ)?;
            *change_id = require_identity(change_id, "changeId")?;
            v
        }
    };
    Ok((mid, rev, cmd))
}

// ── 세계관 5개 HTTP 핸들러 ──────────────────────────────────────────────────

fn list_worldviews(state: &CoreState, ledger: &Mutex<ProductionCollaborationLedger>, ctx: &RequestContext, org_id: &str) -> Result<HttpResponse, ApiError> {
    let actor = resolve_production_actor(state, ctx, "로그인이 필요합니다.")?;
    let payload = run_ledger(state, ledger, true, |data| {
        let org_role = data.org_members.get(&format!("{org_id}:{}", actor.id)).map(|m| m.role.as_str());
        let mut rows: Vec<(&OrgWorldviewRecord, &'static str)> = data.worldviews.values()
            .filter(|w| w.organization_id == org_id)
            .filter_map(|w| resolve_worldview_permission(org_role, owned_work_perm(state, data, &actor.id, &w.id)).map(|p| (w, p)))
            .collect();
        rows.sort_by(|(a, _), (b, _)| b.created_at.cmp(&a.created_at).then_with(|| a.id.cmp(&b.id)));
        let worldviews: Vec<Value> = rows.into_iter().map(|(w, perm)| {
            let mut obj = worldview_json(w);
            if let Value::Object(ref mut m) = obj { m.insert("myPermission".into(), json!(perm)); }
            obj
        }).collect();
        Ok(json!({ "worldviews": worldviews }))
    })?;
    Ok(no_store_json(200, &payload))
}

fn create_worldview(state: &CoreState, ledger: &Mutex<ProductionCollaborationLedger>, req: &HttpRequest, ctx: &RequestContext, org_id: &str) -> Result<HttpResponse, ApiError> {
    let actor = resolve_production_actor(state, ctx, "로그인이 필요합니다.")?;
    let body: CreateWorldviewBody = parse_strict_json(req, BAD_REQ)?;
    let mutation_id = check_uuid(&body.mutation_id, BAD_REQ)?;
    let title = trim_bounded(&body.title, 1, 60, BAD_REQ)?;
    let summary = trim_bounded(&body.summary, 0, 1000, BAD_REQ)?;
    let canonical = json!({ "type": "create-worldview", "organizationId": org_id, "mutationId": mutation_id, "title": title, "summary": summary });
    let now_iso = format_iso8601_utc(now_ms());
    let payload = run_ledger(state, ledger, false, |data| {
        let role = data.org_members.get(&format!("{org_id}:{}", actor.id)).map(|m| m.role.clone())
            .ok_or_else(|| ApiError::not_found("접근 가능한 조직이 없습니다."))?;
        if !perm_at_least(org_role_perm(&role), "edit") {
            return Err(ApiError::forbidden("세계관을 만들 권한이 없습니다."));
        }
        if let Some(replay) = check_wv_receipt(data, &actor.id, &mutation_id, &canonical, true)? { return Ok(replay); }
        let count = data.worldviews.values().filter(|w| w.organization_id == org_id).count();
        if count >= LIMIT_WORLDVIEWS_PER_ORG { return Err(wv_quota("worldviews", count, LIMIT_WORLDVIEWS_PER_ORG)); }
        let wv_id = format!("wv_{}", random_uuid_v4());
        data.worldviews.insert(wv_id.clone(), OrgWorldviewRecord {
            id: wv_id.clone(), organization_id: org_id.to_string(), title: title.clone(), summary,
            revision: 0, created_by: actor.id.clone(), created_at: now_iso.clone(), updated_at: now_iso.clone(),
        });
        let change_id = append_change(data, &wv_id, &actor.id, "worldview-created", format!("세계관 “{title}”을(를) 만들었어요."), &now_iso);
        let result = json!({ "organizationId": org_id, "worldviewId": wv_id, "revision": 0, "changeId": change_id });
        save_receipt(&mut data.org_receipts, &actor.id, &mutation_id, &canonical, &result, &now_iso);
        Ok(result)
    })?;
    Ok(no_store_json(201, &payload))
}

fn worldview_detail_json(
    state: &CoreState, data: &ProductionCollaborationLedger, wv: &OrgWorldviewRecord, perm: &str, change_limit: usize,
) -> Value {
    let wv_id = wv.id.as_str();
    let mut chars: Vec<&WorldviewCharacterRecord> = data.worldview_characters.get(wv_id).map(|v| v.iter().collect()).unwrap_or_default();
    chars.sort_by(|a, b| a.created_at.cmp(&b.created_at).then_with(|| a.id.cmp(&b.id)));
    let characters: Vec<Value> = chars.into_iter().map(|c| json!({
        "id": c.id, "worldviewId": c.worldview_id, "name": c.name, "roleTitle": c.role_title,
        "faction": c.faction, "description": c.description, "revision": 0, "createdBy": wv.created_by,
        "createdAt": c.created_at, "updatedAt": c.updated_at,
    })).collect();
    let mut links_raw: Vec<&WorldviewWorkLinkRecord> = data.worldview_links.get(wv_id).map(|v| v.iter().collect()).unwrap_or_default();
    links_raw.sort_by(|a, b| a.linked_at.cmp(&b.linked_at).then_with(|| a.work_id.cmp(&b.work_id)));
    let works_guard = state.creator_studio.inner.read().ok();
    let links: Vec<Value> = links_raw.into_iter().map(|l| {
        let work_title = works_guard.as_ref().and_then(|g| g.works.get(&l.work_id)).map(|w| w.title.as_str()).filter(|s| !s.is_empty()).unwrap_or("작품");
        json!({ "worldviewId": l.worldview_id, "workId": l.work_id, "workTitle": work_title, "permission": l.permission, "linkedBy": l.linked_by, "linkedAt": l.linked_at })
    }).collect();
    json!({
        "worldview": worldview_json(wv), "myPermission": perm, "characters": characters,
        "links": links, "changes": change_list_json(state, data, wv_id, None, change_limit),
    })
}

pub(super) fn linked_worldview_rows<'a>(
    data: &'a ProductionCollaborationLedger, actor_id: &str, work_id: &str, is_owner: bool,
) -> Vec<(&'a OrgWorldviewRecord, &'a WorldviewWorkLinkRecord, &'static str)> {
    let mut rows = Vec::new();
    for wv in data.worldviews.values() {
        let Some(link) = data.worldview_links.get(&wv.id).and_then(|links| links.iter().find(|link| link.work_id == work_id)) else { continue; };
        let role = data.org_members.get(&format!("{}:{}", wv.organization_id, actor_id)).map(|m| m.role.as_str());
        // Only this work's link can grant the work-owner permission.
        if let Some(perm) = resolve_worldview_permission(role, is_owner.then_some(link.permission.as_str())) {
            rows.push((wv, link, perm));
        }
    }
    rows.sort_by(|(a, al, _), (b, bl, _)| al.linked_at.cmp(&bl.linked_at).then_with(|| a.id.cmp(&b.id)));
    rows
}

fn list_worldviews_by_work(
    state: &CoreState, ledger: &Mutex<ProductionCollaborationLedger>, ctx: &RequestContext, work_id: &str,
) -> Result<HttpResponse, ApiError> {
    let result = (|| {
        let actor = resolve_production_actor(state, ctx, "로그인이 필요합니다.")?;
        let payload = run_ledger(state, ledger, true, |data| {
            let is_owner = {
                let guard = state.creator_studio.inner.read().map_err(|_| ApiError::not_found("작품을 찾을 수 없습니다."))?;
                let work = guard.works.get(work_id).ok_or_else(|| ApiError::not_found("작품을 찾을 수 없습니다."))?;
                work.author_id == actor.id
            };
            let rows = linked_worldview_rows(data, &actor.id, work_id, is_owner);
            if !is_owner && rows.is_empty() { return Err(ApiError::not_found("작품을 찾을 수 없습니다.")); }
            Ok(json!({ "worldviews": rows.into_iter().map(|(wv, _, perm)| worldview_detail_json(state, data, wv, perm, 100)).collect::<Vec<_>>() }))
        })?;
        Ok(super::pg17::private_no_store_json(200, &payload))
    })();
    result.map_err(super::pg17::private_no_store_err)
}

fn worldview_detail(state: &CoreState, ledger: &Mutex<ProductionCollaborationLedger>, ctx: &RequestContext, org_id: &str, wv_id: &str) -> Result<HttpResponse, ApiError> {
    let actor = resolve_production_actor(state, ctx, "로그인이 필요합니다.")?;
    let payload = run_ledger(state, ledger, true, |data| {
        let wv = data.worldviews.get(wv_id).filter(|w| w.organization_id == org_id).ok_or_else(|| ApiError::not_found("세계관을 찾을 수 없습니다."))?;
        let org_role = data.org_members.get(&format!("{org_id}:{}", actor.id)).map(|m| m.role.as_str());
        let perm = resolve_worldview_permission(org_role, owned_work_perm(state, data, &actor.id, wv_id)).ok_or_else(|| ApiError::not_found("세계관을 찾을 수 없습니다."))?;
        Ok(worldview_detail_json(state, data, wv, perm, 50))
    })?;
    Ok(no_store_json(200, &payload))
}

fn worldview_changes(state: &CoreState, ledger: &Mutex<ProductionCollaborationLedger>, req: &HttpRequest, ctx: &RequestContext, org_id: &str, wv_id: &str) -> Result<HttpResponse, ApiError> {
    let actor = resolve_production_actor(state, ctx, "로그인이 필요합니다.")?;
    if req.query.keys().any(|k| k != "since") { return Err(ApiError::bad_request(BAD_REQ)); }
    let since_ms = req.query_first("since").map(|r| parse_iso8601_ms(r).ok_or_else(|| ApiError::bad_request(BAD_REQ))).transpose()?;
    let payload = run_ledger(state, ledger, true, |data| {
        if data.worldviews.get(wv_id).is_none_or(|w| w.organization_id != org_id) {
            return Err(ApiError::not_found("세계관을 찾을 수 없습니다."));
        }
        let org_role = data.org_members.get(&format!("{org_id}:{}", actor.id)).map(|m| m.role.as_str());
        if resolve_worldview_permission(org_role, owned_work_perm(state, data, &actor.id, wv_id)).is_none() {
            return Err(ApiError::not_found("세계관을 찾을 수 없습니다."));
        }
        Ok(json!({ "changes": change_list_json(state, data, wv_id, since_ms, 100) }))
    })?;
    Ok(no_store_json(200, &payload))
}

fn worldview_command(state: &CoreState, ledger: &Mutex<ProductionCollaborationLedger>, req: &HttpRequest, ctx: &RequestContext, org_id: &str, wv_id: &str) -> Result<HttpResponse, ApiError> {
    let actor = resolve_production_actor(state, ctx, "로그인이 필요합니다.")?;
    let raw: WvCmd = parse_strict_json(req, BAD_REQ)?;
    let (mutation_id, expected_revision, cmd) = normalize_wv_cmd(raw)?;
    let need = match &cmd {
        WvCmd::LinkWork { .. } | WvCmd::UnlinkWork { .. } | WvCmd::SetWorkPermission { .. } | WvCmd::ApproveChange { .. } => "approve",
        _ => "edit",
    };
    let canonical = json!({ "organizationId": org_id, "worldviewId": wv_id, "command": &cmd });
    let now_iso = format_iso8601_utc(now_ms());
    let payload = run_ledger(state, ledger, false, |data| {
        let wv_rev = data.worldviews.get(wv_id).filter(|w| w.organization_id == org_id).map(|w| w.revision)
            .ok_or_else(|| ApiError::not_found("세계관을 찾을 수 없습니다."))?;
        let org_role = data.org_members.get(&format!("{org_id}:{}", actor.id)).map(|m| m.role.clone());
        let perm = resolve_worldview_permission(org_role.as_deref(), owned_work_perm(state, data, &actor.id, wv_id))
            .ok_or_else(|| ApiError::not_found("세계관을 찾을 수 없습니다."))?;
        if !perm_at_least(Some(perm), need) { return Err(ApiError::forbidden("세계관 권한이 부족합니다.")); }
        if let Some(replay) = check_wv_receipt(data, &actor.id, &mutation_id, &canonical, false)? { return Ok(replay); }
        if wv_rev != expected_revision {
            return Err(ApiError::conflict("org_worldview_revision_conflict", "다른 변경이 있습니다. 새로고침 후 다시 확인해주세요.", Some(json!({ "currentRevision": wv_rev }))));
        }
        let mut char_id_out: Option<String> = None;
        let (action, summary) = match cmd {
            WvCmd::UpdateWorldview { title, summary, .. } => {
                if let Some(wv) = data.worldviews.get_mut(wv_id) { wv.title = title.clone(); wv.summary = summary; }
                ("worldview-updated", format!("세계관 제목·설명을 “{title}”(으)로 바꿨어요."))
            }
            WvCmd::AddCharacter { name, role_title, faction, description, .. } => {
                let count = data.worldview_characters.get(wv_id).map_or(0, Vec::len);
                if count >= LIMIT_CHARS_PER_WORLDVIEW { return Err(wv_quota("characters", count, LIMIT_CHARS_PER_WORLDVIEW)); }
                let cid = format!("chr_{}", random_uuid_v4());
                data.worldview_characters.entry(wv_id.to_string()).or_default().push(WorldviewCharacterRecord {
                    id: cid.clone(), worldview_id: wv_id.to_string(), name: name.clone(),
                    role_title, faction, description, created_at: now_iso.clone(), updated_at: now_iso.clone(),
                });
                char_id_out = Some(cid);
                ("character-added", format!("캐릭터 “{name}”을(를) 추가했어요."))
            }
            WvCmd::UpdateCharacter { character_id, name, role_title, faction, description, .. } => {
                let entry = data.worldview_characters.get_mut(wv_id).and_then(|v| v.iter_mut().find(|c| c.id == character_id))
                    .ok_or_else(|| ApiError::not_found("캐릭터를 찾을 수 없습니다."))?;
                entry.name = name.clone(); entry.role_title = role_title; entry.faction = faction;
                entry.description = description; entry.updated_at = now_iso.clone();
                ("character-updated", format!("캐릭터 “{name}”을(를) 고쳤어요."))
            }
            WvCmd::RemoveCharacter { character_id, .. } => {
                let list = data.worldview_characters.get_mut(wv_id).ok_or_else(|| ApiError::not_found("캐릭터를 찾을 수 없습니다."))?;
                let idx = list.iter().position(|c| c.id == character_id).ok_or_else(|| ApiError::not_found("캐릭터를 찾을 수 없습니다."))?;
                let removed = list.remove(idx);
                ("character-removed", format!("캐릭터 “{}”을(를) 지웠어요.", removed.name))
            }
            WvCmd::LinkWork { work_id, permission, .. } => {
                let (work_owner, work_title) = {
                    let guard = state.creator_studio.inner.read().map_err(|_| ApiError::not_found("작품을 찾을 수 없습니다."))?;
                    let work = guard.works.get(&work_id).ok_or_else(|| ApiError::not_found("작품을 찾을 수 없습니다."))?;
                    (work.author_id.clone(), work.title.clone())
                };
                if work_owner != actor.id && !matches!(org_role.as_deref(), Some("owner" | "admin")) {
                    return Err(ApiError::forbidden("본인 작품만 연결할 수 있습니다."));
                }
                let links = data.worldview_links.entry(wv_id.to_string()).or_default();
                if let Some(existing) = links.iter_mut().find(|l| l.work_id == work_id) {
                    existing.permission = permission;
                } else {
                    if links.len() >= LIMIT_LINKS_PER_WORLDVIEW { return Err(wv_quota("workLinks", links.len(), LIMIT_LINKS_PER_WORLDVIEW)); }
                    links.push(WorldviewWorkLinkRecord {
                        worldview_id: wv_id.to_string(), work_id, permission, linked_by: actor.id.clone(), linked_at: now_iso.clone(),
                    });
                }
                ("work-linked", format!("작품 “{work_title}”을(를) 연결했어요."))
            }
            WvCmd::UnlinkWork { work_id, .. } => {
                let links = data.worldview_links.get_mut(wv_id).ok_or_else(|| ApiError::not_found("연결된 작품을 찾을 수 없습니다."))?;
                let before = links.len();
                links.retain(|l| l.work_id != work_id);
                if links.len() == before { return Err(ApiError::not_found("연결된 작품을 찾을 수 없습니다.")); }
                ("work-unlinked", "작품 연결을 해제했어요.".into())
            }
            WvCmd::SetWorkPermission { work_id, permission, .. } => {
                let link = data.worldview_links.get_mut(wv_id).and_then(|v| v.iter_mut().find(|l| l.work_id == work_id))
                    .ok_or_else(|| ApiError::not_found("연결된 작품을 찾을 수 없습니다."))?;
                let label = match permission.as_str() { "read" => "읽기", "edit" => "편집", _ => "승인" };
                link.permission = permission;
                ("work-permission-changed", format!("작품 권한을 {label}(으)로 바꿨어요."))
            }
            WvCmd::ApproveChange { change_id, .. } => {
                let change = data.worldview_changes.get_mut(wv_id).and_then(|v| v.iter_mut().find(|c| c.id == change_id))
                    .ok_or_else(|| ApiError::not_found("변경 내역을 찾을 수 없습니다."))?;
                if change.approved_at.is_some() { return Err(ApiError::conflict("already_approved", "이미 승인된 변경입니다.", None)); }
                change.approved_by = Some(actor.id.clone());
                change.approved_at = Some(now_iso.clone());
                ("change-approved", "변경 내용을 승인했어요.".into())
            }
        };
        let wv = data.worldviews.get_mut(wv_id).ok_or_else(|| ApiError::not_found("세계관을 찾을 수 없습니다."))?;
        wv.revision += 1;
        wv.updated_at = now_iso.clone();
        let revision = wv.revision;
        let change_id = append_change(data, wv_id, &actor.id, action, summary, &now_iso);
        let mut out = Map::new();
        out.insert("organizationId".into(), json!(org_id));
        out.insert("worldviewId".into(), json!(wv_id));
        out.insert("revision".into(), json!(revision));
        out.insert("changeId".into(), json!(change_id));
        if let Some(cid) = char_id_out { out.insert("characterId".into(), json!(cid)); }
        let result = Value::Object(out);
        save_receipt(&mut data.org_receipts, &actor.id, &mutation_id, &canonical, &result, &now_iso);
        Ok(result)
    })?;
    Ok(no_store_json(201, &payload))
}

// ── 공용 라이브러리 (3개 HTTP 핸들러) ───────────────────────────────────────

struct ViewerCtx {
    user_id: String,
    work_id: Option<String>,
    workspace_id: Option<String>,
    team_role: Option<String>,
    org_roles: BTreeMap<String, String>,
    org_linked_workspaces: BTreeMap<String, Vec<String>>,
}

impl ViewerCtx {
    fn to_json(&self) -> Value {
        json!({
            "userId": self.user_id, "workId": self.work_id, "workspaceId": self.workspace_id,
            "teamRole": self.team_role, "organizationRoles": self.org_roles,
            "organizationLinkedWorkspaces": self.org_linked_workspaces,
        })
    }
}

fn build_viewer_ctx(state: &CoreState, data: &ProductionCollaborationLedger, actor_id: &str, work_id: Option<&str>, workspace_id: Option<&str>) -> ViewerCtx {
    let mut org_roles = BTreeMap::new();
    for m in data.org_members.values().filter(|m| m.user_id == actor_id) {
        org_roles.insert(m.organization_id.clone(), m.role.clone());
    }
    let mut org_linked_workspaces = BTreeMap::new();
    for org_id in org_roles.keys() {
        if let Some(links) = data.org_linked_workspaces.get(org_id).filter(|l| !l.is_empty()) {
            org_linked_workspaces.insert(org_id.clone(), links.clone());
        }
    }
    let verified_work_id = work_id.and_then(|wid| {
        state.creator_studio.inner.read().ok()?.works.get(wid).filter(|w| w.author_id == actor_id).map(|_| wid.to_string())
    });
    let (verified_ws_id, team_role) = workspace_id
        .and_then(|wsid| data.workspace_members.get(&format!("{wsid}:{actor_id}")).map(|m| (Some(wsid.to_string()), Some(m.role.clone()))))
        .unwrap_or((None, None));
    if let Some(ref wsid) = verified_ws_id {
        for (org_id, links) in &data.org_linked_workspaces {
            if !org_linked_workspaces.contains_key(org_id) && links.iter().any(|w| w == wsid) {
                org_linked_workspaces.insert(org_id.clone(), links.clone());
            }
        }
    }
    ViewerCtx { user_id: actor_id.to_string(), work_id: verified_work_id, workspace_id: verified_ws_id, team_role, org_roles, org_linked_workspaces }
}

fn placement_errors(scope: &str, owner: &str, work_id: Option<&str>, ws_id: Option<&str>, org_id: Option<&str>) -> Vec<&'static str> {
    let mut errs = Vec::new();
    if owner.is_empty() { errs.push("owner-required"); }
    match scope {
        "team" => {
            if ws_id.is_none() { errs.push("workspace-required"); }
            if org_id.is_some() { errs.push("organization-not-allowed"); }
        }
        "organization" => {
            if org_id.is_none() { errs.push("organization-required"); }
            if ws_id.is_some() { errs.push("workspace-not-allowed"); }
        }
        "work" => {
            if work_id.is_none() { errs.push("work-required"); }
            if ws_id.is_some() { errs.push("workspace-not-allowed"); }
            if org_id.is_some() { errs.push("organization-not-allowed"); }
        }
        "personal" | "market" => {
            if work_id.is_some() { errs.push("work-not-allowed"); }
            if ws_id.is_some() { errs.push("workspace-not-allowed"); }
            if org_id.is_some() { errs.push("organization-not-allowed"); }
        }
        _ => errs.push("invalid-scope"),
    }
    errs
}

fn can_view_lib(item: &SharedLibraryItemRecord, ctx: &ViewerCtx) -> bool {
    if !placement_errors(&item.scope, &item.owner_user_id, item.work_id.as_deref(), item.workspace_id.as_deref(), item.organization_id.as_deref()).is_empty() {
        return false;
    }
    match item.scope.as_str() {
        "market" => true,
        "personal" => item.owner_user_id == ctx.user_id,
        "work" => ctx.work_id.is_some() && item.work_id == ctx.work_id,
        "team" => ctx.team_role.is_some() && item.workspace_id == ctx.workspace_id,
        "organization" => item.organization_id.as_deref().is_some_and(|oid| {
            ctx.org_roles.get(oid).is_some_and(|r| r != "guest")
                || ctx.workspace_id.as_deref().is_some_and(|ws| ctx.org_linked_workspaces.get(oid).is_some_and(|l| l.iter().any(|w| w == ws)))
        }),
        _ => false,
    }
}

fn can_publish_scope(scope: &str, ctx: &ViewerCtx, ws: Option<&str>, org: Option<&str>) -> bool {
    match scope {
        "personal" => true,
        "work" => ctx.work_id.is_some(),
        "team" => {
            let target = ws.or(ctx.workspace_id.as_deref());
            target.is_some() && target == ctx.workspace_id.as_deref() && ctx.team_role.as_deref().is_some_and(|r| r != "guest")
        }
        "organization" => org.and_then(|o| ctx.org_roles.get(o)).is_some_and(|r| matches!(r.as_str(), "owner" | "admin" | "manager")),
        _ => false,
    }
}

fn can_manage_lib(item: &SharedLibraryItemRecord, ctx: &ViewerCtx) -> bool {
    item.owner_user_id == ctx.user_id
        || (item.scope == "work" && ctx.work_id.is_some() && item.work_id == ctx.work_id)
        || (item.scope == "team" && item.workspace_id == ctx.workspace_id && matches!(ctx.team_role.as_deref(), Some("owner" | "admin")))
        || (item.scope == "organization" && item.organization_id.as_deref().and_then(|o| ctx.org_roles.get(o)).is_some_and(|r| matches!(r.as_str(), "owner" | "admin")))
}

fn scope_rank(scope: &str) -> u8 { match scope { "organization" => 0, "team" => 1, "work" => 2, "personal" => 3, _ => 4 } }

fn lib_item_json(item: &SharedLibraryItemRecord) -> Value {
    json!({
        "id": item.id, "kind": item.kind, "title": item.title,
        "placement": { "scope": item.scope, "ownerUserId": item.owner_user_id, "workId": item.work_id, "workspaceId": item.workspace_id, "organizationId": item.organization_id },
        "revision": item.revision, "updatedAt": item.updated_at,
    })
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct PlacementInput { scope: String, #[serde(default)] work_id: Option<String>, #[serde(default)] workspace_id: Option<String>, #[serde(default)] organization_id: Option<String> }

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct CreateLibBody { kind: String, title: String, placement: PlacementInput }

#[derive(Deserialize)]
#[serde(tag = "type", rename_all = "kebab-case", deny_unknown_fields)]
enum SharedLibCmd {
    #[serde(rename_all = "camelCase")]
    SetScope { item_id: String, placement: PlacementInput },
    #[serde(rename_all = "camelCase")]
    Remove { item_id: String },
}

fn normalize_placement(pl: PlacementInput) -> Result<PlacementInput, ApiError> {
    if !matches!(pl.scope.as_str(), "personal" | "work" | "team" | "organization" | "market") {
        return Err(ApiError::bad_request(BAD_REQ));
    }
    Ok(PlacementInput {
        scope: pl.scope,
        work_id: pl.work_id.map(|s| trim_bounded(&s, 1, 160, BAD_REQ)).transpose()?,
        workspace_id: pl.workspace_id.map(|s| trim_bounded(&s, 1, 160, BAD_REQ)).transpose()?,
        organization_id: pl.organization_id.map(|s| trim_bounded(&s, 1, 160, BAD_REQ)).transpose()?,
    })
}

fn list_shared_library(state: &CoreState, ledger: &Mutex<ProductionCollaborationLedger>, req: &HttpRequest, ctx: &RequestContext) -> Result<HttpResponse, ApiError> {
    let actor = resolve_production_actor(state, ctx, "로그인이 필요합니다.")?;
    if req.query.keys().any(|k| k != "workId" && k != "workspaceId" && k != "organizationId") { return Err(ApiError::bad_request(BAD_REQ)); }
    let work_id = req.query_first("workId").map(|s| trim_bounded(s, 1, 160, BAD_REQ)).transpose()?;
    let workspace_id = req.query_first("workspaceId").map(|s| trim_bounded(s, 1, 160, BAD_REQ)).transpose()?;
    let organization_id = req.query_first("organizationId").map(|s| trim_bounded(s, 1, 160, BAD_REQ)).transpose()?;
    let payload = run_ledger(state, ledger, true, |data| {
        let vctx = build_viewer_ctx(state, data, &actor.id, work_id.as_deref(), workspace_id.as_deref());
        let mut visible: Vec<&SharedLibraryItemRecord> = if let Some(target_org_id) = organization_id.as_deref() {
            if !vctx.org_roles.contains_key(target_org_id)
                && !vctx.org_linked_workspaces.contains_key(target_org_id)
            {
                Vec::new()
            } else {
                data.shared_library_items
                    .values()
                    .filter(|i| can_view_lib(i, &vctx) && i.scope == "organization" && i.organization_id.as_deref() == Some(target_org_id))
                    .collect()
            }
        } else {
            data.shared_library_items.values().filter(|i| can_view_lib(i, &vctx)).collect()
        };
        visible.sort_by(|a, b| scope_rank(&a.scope).cmp(&scope_rank(&b.scope)).then_with(|| a.title.cmp(&b.title)).then_with(|| a.id.cmp(&b.id)));
        visible.truncate(if organization_id.is_some() { 5_000 } else { 500 });
        Ok(json!({ "items": visible.into_iter().map(lib_item_json).collect::<Vec<_>>(), "context": vctx.to_json() }))
    })?;
    Ok(no_store_json(200, &payload))
}

fn create_shared_library(state: &CoreState, ledger: &Mutex<ProductionCollaborationLedger>, req: &HttpRequest, ctx: &RequestContext) -> Result<HttpResponse, ApiError> {
    let actor = resolve_production_actor(state, ctx, "로그인이 필요합니다.")?;
    let body: CreateLibBody = parse_strict_json(req, BAD_REQ)?;
    if !matches!(body.kind.as_str(), "asset" | "brush" | "template") { return Err(ApiError::bad_request(BAD_REQ)); }
    let title = trim_bounded(&body.title, 1, 120, BAD_REQ)?;
    let pl = normalize_placement(body.placement)?;
    let now_iso = format_iso8601_utc(now_ms());
    let payload = run_ledger(state, ledger, false, |data| {
        let errs = placement_errors(&pl.scope, &actor.id, pl.work_id.as_deref(), pl.workspace_id.as_deref(), pl.organization_id.as_deref());
        if !errs.is_empty() {
            return Err(ApiError::conflict("invalid_placement", "배치 정보가 올바르지 않습니다.", Some(json!({ "errors": errs }))));
        }
        let vctx = build_viewer_ctx(state, data, &actor.id, pl.work_id.as_deref(), pl.workspace_id.as_deref());
        if !can_publish_scope(&pl.scope, &vctx, pl.workspace_id.as_deref(), pl.organization_id.as_deref()) {
            return Err(ApiError::forbidden("이 스코프에 올릴 권한이 없습니다."));
        }
        if pl.scope == "team" {
            if let Some(ref ws_id) = pl.workspace_id {
                let count = data.shared_library_items.values().filter(|i| i.scope == "team" && i.workspace_id.as_deref() == Some(ws_id)).count();
                if count >= LIMIT_TEAM_LIB_ITEMS { return Err(wv_quota("teamItems", count, LIMIT_TEAM_LIB_ITEMS)); }
            }
        }
        if pl.scope == "organization" {
            if let Some(ref org_id) = pl.organization_id {
                let count = data.shared_library_items.values().filter(|i| i.scope == "organization" && i.organization_id.as_deref() == Some(org_id)).count();
                if count >= LIMIT_ORG_LIB_ITEMS { return Err(wv_quota("organizationItems", count, LIMIT_ORG_LIB_ITEMS)); }
            }
        }
        let id = format!("slib_{}", random_uuid_v4());
        let rec = SharedLibraryItemRecord {
            id: id.clone(), kind: body.kind, title, owner_user_id: actor.id.clone(), scope: pl.scope,
            work_id: pl.work_id, workspace_id: pl.workspace_id, organization_id: pl.organization_id,
            revision: 0, created_at: now_iso.clone(), updated_at: now_iso.clone(),
        };
        let out = lib_item_json(&rec);
        data.shared_library_items.insert(id, rec);
        Ok(out)
    })?;
    Ok(no_store_json(201, &payload))
}

fn command_shared_library(state: &CoreState, ledger: &Mutex<ProductionCollaborationLedger>, req: &HttpRequest, ctx: &RequestContext) -> Result<HttpResponse, ApiError> {
    let actor = resolve_production_actor(state, ctx, "로그인이 필요합니다.")?;
    let cmd: SharedLibCmd = parse_strict_json(req, BAD_REQ)?;
    let now_iso = format_iso8601_utc(now_ms());
    let payload = match cmd {
        SharedLibCmd::Remove { item_id } => {
            let item_id = require_identity(&item_id, "itemId")?;
            run_ledger(state, ledger, false, |data| {
                let item = data.shared_library_items.get(&item_id).ok_or_else(|| ApiError::not_found("소재를 찾을 수 없습니다."))?;
                let vctx = build_viewer_ctx(state, data, &actor.id, item.work_id.as_deref(), item.workspace_id.as_deref());
                if !can_manage_lib(item, &vctx) { return Err(ApiError::forbidden("이 소재를 관리할 권한이 없습니다.")); }
                data.shared_library_items.remove(&item_id);
                Ok(json!({ "removed": true }))
            })?
        }
        SharedLibCmd::SetScope { item_id, placement } => {
            let item_id = require_identity(&item_id, "itemId")?;
            let pl = normalize_placement(placement)?;
            run_ledger(state, ledger, false, |data| {
                let item = data.shared_library_items.get(&item_id).cloned().ok_or_else(|| ApiError::not_found("소재를 찾을 수 없습니다."))?;
                let vctx = build_viewer_ctx(state, data, &actor.id, item.work_id.as_deref(), item.workspace_id.as_deref());
                if !can_manage_lib(&item, &vctx) { return Err(ApiError::forbidden("이 소재를 관리할 권한이 없습니다.")); }
                let errs = placement_errors(&pl.scope, &item.owner_user_id, pl.work_id.as_deref(), pl.workspace_id.as_deref(), pl.organization_id.as_deref());
                if !errs.is_empty() {
                    return Err(ApiError::conflict("invalid_placement", "배치 정보가 올바르지 않습니다.", Some(json!({ "errors": errs }))));
                }
                let target_ctx = build_viewer_ctx(state, data, &actor.id, pl.work_id.as_deref(), pl.workspace_id.as_deref());
                if !can_publish_scope(&pl.scope, &target_ctx, pl.workspace_id.as_deref(), pl.organization_id.as_deref()) {
                    return Err(ApiError::forbidden("이 스코프로 옮길 권한이 없습니다."));
                }
                let entry = data.shared_library_items.get_mut(&item_id).ok_or_else(|| ApiError::not_found("소재를 찾을 수 없습니다."))?;
                entry.scope = pl.scope; entry.work_id = pl.work_id; entry.workspace_id = pl.workspace_id;
                entry.organization_id = pl.organization_id; entry.revision += 1; entry.updated_at = now_iso.clone();
                Ok(json!({ "item": lib_item_json(entry) }))
            })?
        }
    };
    Ok(no_store_json(201, &payload))
}
