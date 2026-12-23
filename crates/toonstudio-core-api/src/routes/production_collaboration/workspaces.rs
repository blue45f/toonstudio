#![forbid(unsafe_code)]
//! 팀 워크스페이스(`TeamWorkspaceController`, 8개 HTTP 라우트 · 9개 도메인 커맨드).

use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};

use super::ledger::{
    canonical_digest, is_valid_identity, no_store_json, now_ms, require_identity,
    resolve_production_actor, resolve_work_access, ProductionActor, ProductionCollaborationLedger,
    TeamWorkspaceAuditRecord, TeamWorkspaceInviteRecord, TeamWorkspaceMemberRecord,
    TeamWorkspaceRecord,
};
use super::organizations::{
    check_uuid, check_ver, generate_invite_token, inviter_display_name, normalize_email,
    parse_strict_json, quota_err, save_receipt, trim_bounded, user_display_name,
    validate_invite_token, INVITE_TTL_MS,
};
use crate::crypto::{format_iso8601_utc, parse_iso8601_ms, random_uuid_v4, sha256_hex};
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::operation_policy_logic::runtime_license_fingerprint;
use crate::routes::creator_studio_store::TeamMemberRecord;
use crate::routes::domain_store::run_ledger;
use crate::routes::CoreState;
use crate::security_middleware::{database_unavailable_503, ApiError, RequestContext};

const DEFAULT_OWNED_WORKSPACES: usize = 2;
const DEFAULT_MEMBERS_PER_WORKSPACE: usize = 10;
const DEFAULT_PROJECTS_PER_WORKSPACE: usize = 5;
const DEFAULT_DAILY_REALTIME_MINUTES: usize = 180;
const DEFAULT_DAILY_EXPORT_COUNT: usize = 30;
const AUDIT_DEFAULT_LIMIT: usize = 50;
const AUDIT_MAX_LIMIT: usize = 100;
const BAD_REQ: &str = "요청 형식이 올바르지 않아요.";
const AUDIT_ACTIONS: [&str; 11] = [
    "workspace.created", "workspace.rename", "workspace.invite", "workspace.revoke-invite",
    "workspace.change-member-role", "workspace.remove-member", "workspace.transfer-owner",
    "workspace.transfer-work-owner", "workspace.attach-project", "workspace.detach-project",
    "workspace.invite-accepted",
];

pub(crate) fn handle(
    state: &CoreState,
    ledger: &Mutex<ProductionCollaborationLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    segs: &[&str],
) -> Result<Option<HttpResponse>, ApiError> {
    if segs.is_empty() || !segs[0].eq_ignore_ascii_case("workspaces") { return Ok(None); }
    match (&req.method, segs.len()) {
        (HttpMethod::Get | HttpMethod::Head, 1) => list_workspaces(state, ledger, ctx).map(Some),
        (HttpMethod::Post, 1) => create_workspace(state, ledger, req, ctx).map(Some),
        (HttpMethod::Post, 2) if segs[1].eq_ignore_ascii_case("preview-invite") => preview_invite(state, ledger, req, ctx).map(Some),
        (HttpMethod::Post, 2) if segs[1].eq_ignore_ascii_case("accept-invite") => accept_invite(state, ledger, req, ctx).map(Some),
        (HttpMethod::Get | HttpMethod::Head, 2) => {
            workspace_detail(state, ledger, ctx, &require_identity(segs[1], "workspaceId")?).map(Some)
        }
        (HttpMethod::Get | HttpMethod::Head, 3) if segs[2].eq_ignore_ascii_case("usage") => {
            workspace_usage(state, ledger, ctx, &require_identity(segs[1], "workspaceId")?).map(Some)
        }
        (HttpMethod::Get | HttpMethod::Head, 3) if segs[2].eq_ignore_ascii_case("audit") => {
            workspace_audit(state, ledger, req, ctx, &require_identity(segs[1], "workspaceId")?).map(Some)
        }
        (HttpMethod::Post, 3) if segs[2].eq_ignore_ascii_case("commands") => {
            workspace_command(state, ledger, req, ctx, &require_identity(segs[1], "workspaceId")?).map(Some)
        }
        _ => Ok(None),
    }
}

struct EffectivePolicy {
    mode: String, revision: i64, enabled: bool, disabled_reason: String,
    owned_workspaces: usize, members_per_workspace: usize, projects_per_workspace: usize,
    daily_realtime_minutes: usize, daily_export_count: usize,
}

fn load_effective_policy(state: &CoreState, actor_id: &str, now: u64) -> EffectivePolicy {
    let fp = runtime_license_fingerprint();
    let val = state.storage.get_operation_policy_public(actor_id, fp.as_deref(), now).ok();
    let mode = val.as_ref().and_then(|v| v.get("mode")).and_then(Value::as_str).unwrap_or("free").to_string();
    let revision = val.as_ref().and_then(|v| v.get("revision")).and_then(Value::as_i64).unwrap_or(0);
    let tw = val.as_ref().and_then(|v| v.get("features")).and_then(|f| f.get("team-workspace"));
    let enabled = tw.and_then(|x| x.get("enabled")).and_then(Value::as_bool).unwrap_or(true);
    let disabled_reason = tw.and_then(|x| x.get("reason")).and_then(Value::as_str).unwrap_or("운영 설정에서 비활성화되어 있어요.").to_string();
    let lim = val.as_ref().and_then(|v| v.get("limits"));
    let get = |k: &str, d: usize| lim.and_then(|l| l.get(k)).and_then(Value::as_u64).and_then(|n| usize::try_from(n).ok()).unwrap_or(d);
    EffectivePolicy {
        mode, revision, enabled, disabled_reason,
        owned_workspaces: get("ownedWorkspaces", DEFAULT_OWNED_WORKSPACES),
        members_per_workspace: get("membersPerWorkspace", DEFAULT_MEMBERS_PER_WORKSPACE),
        projects_per_workspace: get("projectsPerWorkspace", DEFAULT_PROJECTS_PER_WORKSPACE),
        daily_realtime_minutes: get("dailyRealtimeMinutes", DEFAULT_DAILY_REALTIME_MINUTES),
        daily_export_count: get("dailyExportCount", DEFAULT_DAILY_EXPORT_COUNT),
    }
}

fn require_admission(state: &CoreState, actor_id: &str, now: u64) -> Result<EffectivePolicy, ApiError> {
    let policy = load_effective_policy(state, actor_id, now);
    if !policy.enabled {
        return Err(ApiError::new(403, json!({
            "statusCode": 403, "error": "Forbidden", "code": "operation_policy_restricted",
            "message": policy.disabled_reason, "revision": policy.revision,
        })));
    }
    Ok(policy)
}

fn next_seoul_day_iso(now: u64) -> String {
    const OFFSET_MS: u64 = 9 * 60 * 60 * 1000;
    const DAY_MS: u64 = 86_400_000;
    format_iso8601_utc(((now + OFFSET_MS) / DAY_MS + 1) * DAY_MS - OFFSET_MS)
}

fn is_ws_manager(role: &str) -> bool { matches!(role, "owner" | "admin") }
fn member_key(ws_id: &str, user_id: &str) -> String { format!("{ws_id}:{user_id}") }

fn ws_quota(resource: &str, current: usize, limit: usize) -> ApiError {
    quota_err(resource, current, limit, "이용 한도에 도달했어요. 사용 중인 항목을 정리한 뒤 다시 시도해주세요.")
}

fn project_work_and_title(data: &ProductionCollaborationLedger, project_id: &str) -> Option<(String, String)> {
    let proj = data.projects.get(project_id)?;
    let work_id = proj.get("workId").and_then(Value::as_str).map(str::to_string)
        .or_else(|| data.project_by_work.iter().find_map(|(w, p)| (p == project_id).then(|| w.clone())))?;
    let title = proj.get("title").and_then(Value::as_str).unwrap_or("").to_string();
    Some((work_id, title))
}

fn pending_count(data: &ProductionCollaborationLedger, ws_id: &str, now: u64) -> usize {
    data.workspace_invites.values()
        .filter(|i| i.workspace_id == ws_id && i.revoked_at.is_none() && i.accepted_at.is_none() && i.expires_at_ms > now)
        .count()
}

fn member_count(data: &ProductionCollaborationLedger, ws_id: &str) -> usize {
    data.workspace_members.values().filter(|m| m.workspace_id == ws_id).count()
}

fn ws_summary(state: &CoreState, data: &ProductionCollaborationLedger, ws: &TeamWorkspaceRecord, role: &str, actor_id: &str, now: u64) -> Value {
    let project_count = data.workspace_projects.iter()
        .filter(|(_, attached)| attached.as_str() == ws.id)
        .filter(|(pid, _)| project_work_and_title(data, pid).is_some_and(|(wid, _)| resolve_work_access(state, &wid, actor_id).is_some()))
        .count();
    json!({
        "id": ws.id, "name": ws.name, "ownerUserId": ws.owner_user_id, "revision": ws.revision,
        "role": role, "createdAt": ws.created_at, "projectCount": project_count,
        "memberCount": member_count(data, &ws.id),
        "pendingInvites": if is_ws_manager(role) { pending_count(data, &ws.id, now) } else { 0 },
    })
}

fn check_ws_receipt(data: &ProductionCollaborationLedger, actor_id: &str, mutation_id: &str, canonical: &Value) -> Result<Option<Value>, ApiError> {
    let Some(receipt) = data.workspace_receipts.get(&format!("{actor_id}:{mutation_id}")) else { return Ok(None); };
    let receipt_ws = receipt.response.get("workspaceId").and_then(Value::as_str).unwrap_or("");
    if !data.workspace_members.contains_key(&member_key(receipt_ws, actor_id)) || !data.workspaces.contains_key(receipt_ws) {
        return Err(ApiError::not_found("접근 가능한 워크스페이스가 없어요."));
    }
    if receipt.request_digest != canonical_digest(canonical) {
        return Err(ApiError::conflict("idempotency_key_reuse", "같은 요청 ID의 내용이 달라요.", None));
    }
    Ok(Some(receipt.response.clone()))
}

#[allow(clippy::too_many_arguments)]
fn record_ws_mutation(
    data: &mut ProductionCollaborationLedger, ws_id: &str, actor_id: &str, mutation_id: &str,
    canonical: &Value, response: &Value, action: &str, target_id: &str, revision: i64, now_iso: &str,
) {
    save_receipt(&mut data.workspace_receipts, actor_id, mutation_id, canonical, response, now_iso);
    data.next_workspace_audit_id += 1;
    let id = data.next_workspace_audit_id;
    data.workspace_audits.entry(ws_id.to_string()).or_default().push(TeamWorkspaceAuditRecord {
        id, workspace_id: ws_id.to_string(), actor_user_id: actor_id.to_string(),
        action: action.to_string(), detail: json!({ "targetId": target_id, "revision": revision }),
        created_at: now_iso.to_string(),
    });
}

// ── DTO & 커맨드 정규화 ─────────────────────────────────────────────────────

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct CreateWsBody { mutation_id: String, name: String }

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct PreviewWsInviteBody { token: String }

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct AcceptWsInviteBody { mutation_id: String, token: String }

#[derive(Deserialize, Serialize)]
#[serde(tag = "type", rename_all = "kebab-case", deny_unknown_fields)]
enum WsCmd {
    #[serde(rename_all = "camelCase")]
    Rename { mutation_id: String, expected_revision: i64, name: String },
    #[serde(rename_all = "camelCase")]
    Invite { mutation_id: String, expected_revision: i64, email: String, role: String },
    #[serde(rename_all = "camelCase")]
    RevokeInvite { mutation_id: String, expected_revision: i64, invitation_id: String },
    #[serde(rename_all = "camelCase")]
    ChangeMemberRole { mutation_id: String, expected_revision: i64, user_id: String, role: String },
    #[serde(rename_all = "camelCase")]
    RemoveMember { mutation_id: String, expected_revision: i64, user_id: String },
    #[serde(rename_all = "camelCase")]
    TransferOwner { mutation_id: String, expected_revision: i64, user_id: String },
    #[serde(rename_all = "camelCase")]
    TransferWorkOwner { mutation_id: String, expected_revision: i64, project_id: String, user_id: String },
    #[serde(rename_all = "camelCase")]
    AttachProject { mutation_id: String, expected_revision: i64, project_id: String },
    #[serde(rename_all = "camelCase")]
    DetachProject { mutation_id: String, expected_revision: i64, project_id: String },
}

impl WsCmd {
    fn type_name(&self) -> &'static str {
        match self {
            Self::Rename { .. } => "rename", Self::Invite { .. } => "invite",
            Self::RevokeInvite { .. } => "revoke-invite", Self::ChangeMemberRole { .. } => "change-member-role",
            Self::RemoveMember { .. } => "remove-member", Self::TransferOwner { .. } => "transfer-owner",
            Self::TransferWorkOwner { .. } => "transfer-work-owner", Self::AttachProject { .. } => "attach-project",
            Self::DetachProject { .. } => "detach-project",
        }
    }
}

fn validate_ws_role(raw: &str) -> Result<String, ApiError> {
    match raw { "admin" | "member" | "guest" => Ok(raw.to_string()), _ => Err(ApiError::bad_request(BAD_REQ)) }
}

fn normalize_ws_cmd(mut cmd: WsCmd) -> Result<(String, i64, WsCmd), ApiError> {
    let (mid, rev) = match &mut cmd {
        WsCmd::Rename { mutation_id, expected_revision, name } => {
            let v = check_ver(mutation_id, expected_revision, BAD_REQ)?;
            *name = trim_bounded(name, 1, 20, BAD_REQ)?;
            v
        }
        WsCmd::Invite { mutation_id, expected_revision, email, role } => {
            let v = check_ver(mutation_id, expected_revision, BAD_REQ)?;
            *email = normalize_email(email, BAD_REQ)?;
            *role = validate_ws_role(role)?;
            v
        }
        WsCmd::RevokeInvite { mutation_id, expected_revision, invitation_id } => {
            let v = check_ver(mutation_id, expected_revision, BAD_REQ)?;
            *invitation_id = require_identity(invitation_id, "invitationId")?;
            v
        }
        WsCmd::ChangeMemberRole { mutation_id, expected_revision, user_id, role } => {
            let v = check_ver(mutation_id, expected_revision, BAD_REQ)?;
            *user_id = require_identity(user_id, "userId")?;
            *role = validate_ws_role(role)?;
            v
        }
        WsCmd::RemoveMember { mutation_id, expected_revision, user_id }
        | WsCmd::TransferOwner { mutation_id, expected_revision, user_id } => {
            let v = check_ver(mutation_id, expected_revision, BAD_REQ)?;
            *user_id = require_identity(user_id, "userId")?;
            v
        }
        WsCmd::TransferWorkOwner { mutation_id, expected_revision, project_id, user_id } => {
            let v = check_ver(mutation_id, expected_revision, BAD_REQ)?;
            *project_id = require_identity(project_id, "projectId")?;
            *user_id = require_identity(user_id, "userId")?;
            v
        }
        WsCmd::AttachProject { mutation_id, expected_revision, project_id }
        | WsCmd::DetachProject { mutation_id, expected_revision, project_id } => {
            let v = check_ver(mutation_id, expected_revision, BAD_REQ)?;
            *project_id = require_identity(project_id, "projectId")?;
            v
        }
    };
    Ok((mid, rev, cmd))
}

// ── 8개 HTTP 핸들러 ─────────────────────────────────────────────────────────

fn list_workspaces(state: &CoreState, ledger: &Mutex<ProductionCollaborationLedger>, ctx: &RequestContext) -> Result<HttpResponse, ApiError> {
    let actor = resolve_production_actor(state, ctx, "로그인이 필요해요.")?;
    let now = now_ms();
    let payload = run_ledger(state, ledger, true, |data| {
        let mut rows: Vec<(&TeamWorkspaceRecord, &str)> = data.workspace_members.values()
            .filter(|m| m.user_id == actor.id)
            .filter_map(|m| data.workspaces.get(&m.workspace_id).map(|ws| (ws, m.role.as_str())))
            .collect();
        rows.sort_by(|(a, _), (b, _)| b.created_at.cmp(&a.created_at).then_with(|| a.id.cmp(&b.id)));
        rows.truncate(100);
        let workspaces: Vec<Value> = rows.into_iter().map(|(ws, r)| ws_summary(state, data, ws, r, &actor.id, now)).collect();
        Ok(json!({ "workspaces": workspaces }))
    })?;
    Ok(no_store_json(200, &payload))
}

fn create_workspace(state: &CoreState, ledger: &Mutex<ProductionCollaborationLedger>, req: &HttpRequest, ctx: &RequestContext) -> Result<HttpResponse, ApiError> {
    let actor = resolve_production_actor(state, ctx, "로그인이 필요해요.")?;
    let body: CreateWsBody = parse_strict_json(req, BAD_REQ)?;
    let mutation_id = check_uuid(&body.mutation_id, BAD_REQ)?;
    let name = trim_bounded(&body.name, 1, 20, BAD_REQ)?;
    let canonical = json!({ "type": "create", "mutationId": mutation_id, "name": name });
    let now = now_ms();
    let now_iso = format_iso8601_utc(now);
    let payload = run_ledger(state, ledger, false, |data| {
        if let Some(replay) = check_ws_receipt(data, &actor.id, &mutation_id, &canonical)? { return Ok(replay); }
        let policy = require_admission(state, &actor.id, now)?;
        let owned = data.workspaces.values().filter(|w| w.owner_user_id == actor.id).count();
        if owned >= policy.owned_workspaces { return Err(ws_quota("ownedWorkspaces", owned, policy.owned_workspaces)); }
        let ws_id = format!("ws_{}", random_uuid_v4());
        data.workspaces.insert(ws_id.clone(), TeamWorkspaceRecord {
            id: ws_id.clone(), name, owner_user_id: actor.id.clone(), revision: 0,
            created_at: now_iso.clone(), updated_at: now_iso.clone(),
        });
        data.workspace_members.insert(member_key(&ws_id, &actor.id), TeamWorkspaceMemberRecord {
            workspace_id: ws_id.clone(), user_id: actor.id.clone(), role: "owner".into(), joined_at: now_iso.clone(),
        });
        let result = json!({ "workspaceId": ws_id, "revision": 0 });
        record_ws_mutation(data, &ws_id, &actor.id, &mutation_id, &canonical, &result, "workspace.created", &ws_id, 0, &now_iso);
        Ok(result)
    })?;
    Ok(no_store_json(201, &payload))
}

fn preview_invite(state: &CoreState, ledger: &Mutex<ProductionCollaborationLedger>, req: &HttpRequest, ctx: &RequestContext) -> Result<HttpResponse, ApiError> {
    let actor = resolve_production_actor(state, ctx, "로그인이 필요해요.")?;
    let body: PreviewWsInviteBody = parse_strict_json(req, BAD_REQ)?;
    let token = validate_invite_token(&body.token, BAD_REQ)?;
    if !actor.email_verified || actor.email.is_empty() {
        return Err(ApiError::forbidden("초대받은 이메일의 인증이 필요해요."));
    }
    let token_hash = sha256_hex(token.as_bytes());
    let now = now_ms();
    let payload = run_ledger(state, ledger, true, |data| {
        let inv = data.workspace_invites.values()
            .find(|i| i.token_hash == token_hash && i.revoked_at.is_none() && i.expires_at_ms > now && i.email.eq_ignore_ascii_case(&actor.email))
            .ok_or_else(|| ApiError::not_found("사용 가능한 초대가 없어요. 초대받은 이메일로 로그인해주세요."))?;
        let ws = data.workspaces.get(&inv.workspace_id)
            .ok_or_else(|| ApiError::not_found("사용 가능한 초대가 없어요. 초대받은 이메일로 로그인해주세요."))?;
        Ok(json!({
            "workspaceId": inv.workspace_id, "workspaceName": ws.name, "role": inv.role,
            "inviterName": inviter_display_name(state, &inv.invited_by, &inv.inviter_name),
            "expiresAt": inv.expires_at, "alreadyAccepted": inv.accepted_at.is_some(),
            "alreadyMember": data.workspace_members.contains_key(&member_key(&inv.workspace_id, &actor.id)),
        }))
    })?;
    Ok(no_store_json(201, &payload))
}

fn accept_invite(state: &CoreState, ledger: &Mutex<ProductionCollaborationLedger>, req: &HttpRequest, ctx: &RequestContext) -> Result<HttpResponse, ApiError> {
    let actor = resolve_production_actor(state, ctx, "로그인이 필요해요.")?;
    let body: AcceptWsInviteBody = parse_strict_json(req, BAD_REQ)?;
    let mutation_id = check_uuid(&body.mutation_id, BAD_REQ)?;
    let token = validate_invite_token(&body.token, BAD_REQ)?;
    if !actor.email_verified || actor.email.is_empty() {
        return Err(ApiError::forbidden("초대받은 이메일의 인증이 필요해요."));
    }
    let canonical = json!({ "type": "accept-invite", "mutationId": mutation_id, "token": token });
    let token_hash = sha256_hex(token.as_bytes());
    let now = now_ms();
    let now_iso = format_iso8601_utc(now);
    let payload = run_ledger(state, ledger, false, |data| {
        if let Some(replay) = check_ws_receipt(data, &actor.id, &mutation_id, &canonical)? { return Ok(replay); }
        let inv_id = data.workspace_invites.values()
            .find(|i| i.token_hash == token_hash && i.revoked_at.is_none() && i.expires_at_ms > now && i.email.eq_ignore_ascii_case(&actor.email))
            .map(|i| i.id.clone())
            .ok_or_else(|| ApiError::not_found("사용 가능한 초대가 없어요. 초대받은 이메일로 로그인해주세요."))?;
        let (ws_id, inv_role, was_accepted) = {
            let inv = &data.workspace_invites[&inv_id];
            (inv.workspace_id.clone(), inv.role.clone(), inv.accepted_at.is_some())
        };
        if !data.workspaces.contains_key(&ws_id) { return Err(ApiError::not_found("사용 가능한 초대가 없어요.")); }
        let mem_key = member_key(&ws_id, &actor.id);
        let already = data.workspace_members.contains_key(&mem_key);
        if was_accepted && !already { return Err(ApiError::not_found("이미 사용된 초대예요.")); }
        if !already {
            let policy = require_admission(state, &actor.id, now)?;
            let cap = member_count(data, &ws_id) + pending_count(data, &ws_id, now);
            if cap > policy.members_per_workspace { return Err(ws_quota("members", cap, policy.members_per_workspace)); }
            data.workspace_members.insert(mem_key, TeamWorkspaceMemberRecord {
                workspace_id: ws_id.clone(), user_id: actor.id.clone(), role: inv_role, joined_at: now_iso.clone(),
            });
        }
        if let Some(inv) = data.workspace_invites.get_mut(&inv_id) {
            if inv.accepted_at.is_none() {
                inv.accepted_at = Some(now_iso.clone());
                inv.accepted_by = Some(actor.id.clone());
            }
        }
        let revision = {
            let ws = data.workspaces.get_mut(&ws_id).ok_or_else(|| ApiError::not_found("사용 가능한 초대가 없어요."))?;
            if !was_accepted { ws.revision += 1; }
            ws.updated_at = now_iso.clone();
            ws.revision
        };
        let result = json!({ "workspaceId": ws_id, "revision": revision });
        record_ws_mutation(data, &ws_id, &actor.id, &mutation_id, &canonical, &result, "workspace.invite-accepted", &inv_id, revision, &now_iso);
        Ok(result)
    })?;
    Ok(no_store_json(201, &payload))
}

fn workspace_detail(state: &CoreState, ledger: &Mutex<ProductionCollaborationLedger>, ctx: &RequestContext, ws_id: &str) -> Result<HttpResponse, ApiError> {
    let actor = resolve_production_actor(state, ctx, "로그인이 필요해요.")?;
    let now = now_ms();
    let payload = run_ledger(state, ledger, true, |data| {
        let ws = data.workspaces.get(ws_id).ok_or_else(|| ApiError::not_found("접근 가능한 워크스페이스가 없어요."))?;
        let me = data.workspace_members.get(&member_key(ws_id, &actor.id)).ok_or_else(|| ApiError::not_found("접근 가능한 워크스페이스가 없어요."))?;
        let works_guard = state.creator_studio.inner.read().ok();
        let mut projects_raw: Vec<(String, String, String, String)> = data.workspace_projects.iter()
            .filter(|(_, attached)| attached.as_str() == ws_id)
            .filter_map(|(pid, _)| {
                let (wid, p_title) = project_work_and_title(data, pid)?;
                resolve_work_access(state, &wid, &actor.id)?;
                let work = works_guard.as_ref()?.works.get(&wid)?;
                let title = if p_title.is_empty() { work.title.clone() } else { p_title };
                Some((pid.clone(), wid, title, work.author_id.clone()))
            }).collect();
        projects_raw.sort_by(|a, b| a.2.cmp(&b.2).then_with(|| a.0.cmp(&b.0)));
        let projects: Vec<Value> = projects_raw.into_iter().map(|(id, work_id, title, owner_id)| {
            json!({ "id": id, "workId": work_id, "title": title, "ownerUserId": owner_id })
        }).collect();
        let members: Vec<Value> = if me.role == "guest" { Vec::new() } else {
            let mut list: Vec<&TeamWorkspaceMemberRecord> = data.workspace_members.values().filter(|m| m.workspace_id == ws_id).collect();
            list.sort_by(|a, b| a.joined_at.cmp(&b.joined_at).then_with(|| a.user_id.cmp(&b.user_id)));
            list.into_iter().map(|m| json!({ "userId": m.user_id, "displayName": user_display_name(state, &m.user_id), "role": m.role, "joinedAt": m.joined_at })).collect()
        };
        let invites: Vec<Value> = if !is_ws_manager(&me.role) { Vec::new() } else {
            let mut list: Vec<&TeamWorkspaceInviteRecord> = data.workspace_invites.values()
                .filter(|i| i.workspace_id == ws_id && i.revoked_at.is_none() && i.accepted_at.is_none() && i.expires_at_ms > now).collect();
            list.sort_by(|a, b| a.created_at.cmp(&b.created_at).then_with(|| a.id.cmp(&b.id)));
            list.into_iter().map(|i| json!({ "id": i.id, "email": i.email, "role": i.role, "expiresAt": i.expires_at })).collect()
        };
        Ok(json!({
            "workspace": ws_summary(state, data, ws, &me.role, &actor.id, now),
            "projects": projects, "members": members, "invites": invites,
        }))
    })?;
    Ok(no_store_json(200, &payload))
}

fn workspace_usage(state: &CoreState, ledger: &Mutex<ProductionCollaborationLedger>, ctx: &RequestContext, ws_id: &str) -> Result<HttpResponse, ApiError> {
    let actor = resolve_production_actor(state, ctx, "로그인이 필요해요.")?;
    let now = now_ms();
    let payload = run_ledger(state, ledger, true, |data| {
        let ws = data.workspaces.get(ws_id).ok_or_else(|| ApiError::not_found("접근 가능한 워크스페이스가 없어요."))?;
        let me = data.workspace_members.get(&member_key(ws_id, &actor.id)).ok_or_else(|| ApiError::not_found("접근 가능한 워크스페이스가 없어요."))?;
        if !is_ws_manager(&me.role) { return Err(ApiError::forbidden("운영 사용량은 관리자만 확인할 수 있어요.")); }
        let policy = load_effective_policy(state, &actor.id, now);
        let owned = data.workspaces.values().filter(|w| w.owner_user_id == ws.owner_user_id).count();
        let projects = data.workspace_projects.values().filter(|w| w.as_str() == ws_id).count();
        Ok(json!({
            "policy": {
                "version": "free-operations-v1.1", "ownedWorkspaces": policy.owned_workspaces,
                "projectsPerWorkspace": policy.projects_per_workspace, "membersPerWorkspace": policy.members_per_workspace,
                "dailyRealtimeMinutes": policy.daily_realtime_minutes, "dailyExportCount": policy.daily_export_count,
                "workspaceOriginalBytes": 2_u64 * 1024 * 1024 * 1024, "ownerOriginalBytes": 4_u64 * 1024 * 1024 * 1024,
                "imageBytes": 50_u64 * 1024 * 1024, "imagePixels": 25_000_000_u64,
                "pdfBytes": 50_u64 * 1024 * 1024, "pdfPages": 100,
                "comparisonViews": 4, "sideViews": 2, "queuedJobs": 5, "runningJobs": 1,
                "dailyExports": 20, "activeShares": 20, "defaultShareDays": 7,
            },
            "workspaceId": ws_id, "operationMode": policy.mode, "policyRevision": policy.revision,
            "counters": {
                "ownedWorkspaces": owned, "projects": projects,
                "members": member_count(data, ws_id), "pendingInvites": pending_count(data, ws_id, now),
            },
            "originalStorage": { "status": "not-instrumented", "usedBytes": Value::Null },
            "nextDailyResetAt": next_seoul_day_iso(now),
            "externalAiEnabled": false, "meteredProvidersEnabled": false,
        }))
    })?;
    Ok(no_store_json(200, &payload))
}

fn target_display_name(state: &CoreState, data: &ProductionCollaborationLedger, target_id: &str) -> Option<String> {
    if let Some(n) = state.storage.find_user_by_id(target_id).and_then(|u| u.name).map(|s| s.trim().to_string()).filter(|s| !s.is_empty()) {
        return Some(n);
    }
    if let Some(inv) = data.workspace_invites.get(target_id) { return Some(inv.email.clone()); }
    if let Some(t) = data.projects.get(target_id).and_then(|p| p.get("title")).and_then(Value::as_str).filter(|s| !s.is_empty()) {
        return Some(t.to_string());
    }
    if let Ok(g) = state.creator_studio.inner.read() {
        if let Some(w) = g.works.get(target_id).filter(|w| !w.title.is_empty()) { return Some(w.title.clone()); }
    }
    data.workspaces.get(target_id).map(|w| w.name.clone())
}

fn workspace_audit(state: &CoreState, ledger: &Mutex<ProductionCollaborationLedger>, req: &HttpRequest, ctx: &RequestContext, ws_id: &str) -> Result<HttpResponse, ApiError> {
    let actor = resolve_production_actor(state, ctx, "로그인이 필요해요.")?;
    let allowed = ["from", "to", "actorUserId", "action", "cursor", "limit"];
    if req.query.keys().any(|k| !allowed.contains(&k.as_str())) { return Err(ApiError::bad_request(BAD_REQ)); }
    let from_ms = req.query_first("from").map(|r| parse_iso8601_ms(r).ok_or_else(|| ApiError::bad_request(BAD_REQ))).transpose()?;
    let to_ms = req.query_first("to").map(|r| parse_iso8601_ms(r).ok_or_else(|| ApiError::bad_request(BAD_REQ))).transpose()?;
    if let (Some(f), Some(t)) = (from_ms, to_ms) {
        if f >= t { return Err(ApiError::bad_request("조회 기간의 시작은 종료보다 앞서야 해요.")); }
    }
    let filter_actor = req.query_first("actorUserId").map(|r| {
        let t = r.trim();
        is_valid_identity(t).then(|| t.to_string()).ok_or_else(|| ApiError::bad_request(BAD_REQ))
    }).transpose()?;
    let filter_action = req.query_first("action")
        .map(|r| AUDIT_ACTIONS.contains(&r).then(|| r.to_string()).ok_or_else(|| ApiError::bad_request(BAD_REQ)))
        .transpose()?;
    let cursor = req.query_first("cursor")
        .map(|r| r.parse::<i64>().ok().filter(|&v| v > 0).ok_or_else(|| ApiError::bad_request(BAD_REQ)))
        .transpose()?;
    let limit = match req.query_first("limit") {
        Some(r) => r.parse::<usize>().ok().filter(|&v| (1..=AUDIT_MAX_LIMIT).contains(&v)).ok_or_else(|| ApiError::bad_request(BAD_REQ))?,
        None => AUDIT_DEFAULT_LIMIT,
    };
    let payload = run_ledger(state, ledger, true, |data| {
        if !data.workspaces.contains_key(ws_id) { return Err(ApiError::not_found("접근 가능한 워크스페이스가 없어요.")); }
        let me = data.workspace_members.get(&member_key(ws_id, &actor.id)).ok_or_else(|| ApiError::not_found("접근 가능한 워크스페이스가 없어요."))?;
        if !is_ws_manager(&me.role) { return Err(ApiError::forbidden("감사 로그는 관리자만 확인할 수 있어요.")); }
        let mut rows: Vec<&TeamWorkspaceAuditRecord> = data.workspace_audits.get(ws_id).map(|list| {
            list.iter().filter(|e| {
                let ts = parse_iso8601_ms(&e.created_at);
                from_ms.is_none_or(|f| ts.is_some_and(|t| t >= f))
                    && to_ms.is_none_or(|end| ts.is_some_and(|t| t < end))
                    && filter_actor.as_deref().is_none_or(|a| e.actor_user_id == a)
                    && filter_action.as_deref().is_none_or(|act| e.action == act)
                    && cursor.is_none_or(|c| e.id < c)
            }).collect()
        }).unwrap_or_default();
        rows.sort_by_key(|a| std::cmp::Reverse(a.id));
        let has_more = rows.len() > limit;
        rows.truncate(limit);
        let next_cursor = if has_more { rows.last().map(|r| r.id) } else { None };
        let entries: Vec<Value> = rows.into_iter().map(|e| {
            let target_id = e.detail.get("targetId").and_then(Value::as_str).unwrap_or("");
            let revision = e.detail.get("revision").and_then(Value::as_i64).unwrap_or(0);
            json!({
                "id": e.id, "actorUserId": e.actor_user_id, "actorDisplayName": user_display_name(state, &e.actor_user_id),
                "action": e.action, "targetId": target_id, "targetDisplayName": target_display_name(state, data, target_id),
                "revision": revision, "occurredAt": e.created_at,
            })
        }).collect();
        Ok(json!({ "workspaceId": ws_id, "entries": entries, "nextCursor": next_cursor }))
    })?;
    Ok(no_store_json(200, &payload))
}

#[allow(clippy::too_many_arguments)]
fn apply_ws_cmd(
    state: &CoreState, data: &mut ProductionCollaborationLedger, actor: &ProductionActor,
    ws_id: &str, my_role: &str, cmd: WsCmd, now: u64, now_iso: &str,
) -> Result<(String, Map<String, Value>), ApiError> {
    let mut extra = Map::new();
    let target = match cmd {
        WsCmd::Rename { name, .. } => {
            if let Some(ws) = data.workspaces.get_mut(ws_id) { ws.name = name; }
            ws_id.to_string()
        }
        WsCmd::Invite { email, role, .. } => {
            let policy = require_admission(state, &actor.id, now)?;
            if my_role != "owner" && role == "admin" { return Err(ApiError::forbidden("관리자 초대는 소유자만 할 수 있어요.")); }
            let already = data.workspace_members.values().any(|m| {
                m.workspace_id == ws_id && state.storage.find_user_by_id(&m.user_id).is_some_and(|u| u.email.eq_ignore_ascii_case(&email))
            });
            if already { return Err(ApiError::conflict("already_member", "이미 참여한 구성원이에요.", None)); }
            for inv in data.workspace_invites.values_mut() {
                if inv.workspace_id == ws_id && inv.revoked_at.is_none() && inv.accepted_at.is_none()
                    && (inv.expires_at_ms <= now || inv.email.eq_ignore_ascii_case(&email))
                {
                    inv.revoked_at = Some(now_iso.to_string());
                }
            }
            let cap = member_count(data, ws_id) + pending_count(data, ws_id, now);
            if cap >= policy.members_per_workspace { return Err(ws_quota("members", cap, policy.members_per_workspace)); }
            let token = generate_invite_token()?;
            let invitation_id = format!("inv_{}", random_uuid_v4());
            let expires_at_ms = now + INVITE_TTL_MS;
            let expires_at = format_iso8601_utc(expires_at_ms);
            data.workspace_invites.insert(invitation_id.clone(), TeamWorkspaceInviteRecord {
                id: invitation_id.clone(), workspace_id: ws_id.to_string(), email, role,
                token_hash: sha256_hex(token.as_bytes()), invited_by: actor.id.clone(),
                inviter_name: actor.name.clone(), expires_at: expires_at.clone(), expires_at_ms,
                accepted_at: None, accepted_by: None, revoked_at: None, created_at: now_iso.to_string(),
            });
            extra.insert("invitationId".into(), json!(invitation_id));
            extra.insert("token".into(), json!(token));
            extra.insert("expiresAt".into(), json!(expires_at));
            extra.insert("delivery".into(), json!("manual-link"));
            invitation_id
        }
        WsCmd::RevokeInvite { invitation_id, .. } => {
            if let Some(inv) = data.workspace_invites.get_mut(&invitation_id) {
                if inv.workspace_id == ws_id && inv.accepted_at.is_none() { inv.revoked_at = Some(now_iso.to_string()); }
            }
            invitation_id
        }
        WsCmd::ChangeMemberRole { user_id, role, .. } => {
            let key = member_key(ws_id, &user_id);
            let target_role = data.workspace_members.get(&key).map(|m| m.role.clone()).ok_or_else(|| ApiError::not_found("구성원을 찾을 수 없어요."))?;
            if target_role == "owner" { return Err(ApiError::conflict("owner_protected", "소유권을 먼저 이전해주세요.", None)); }
            if my_role != "owner" && (target_role == "admin" || role == "admin") {
                return Err(ApiError::forbidden("관리자 권한 변경은 소유자만 할 수 있어요."));
            }
            if let Some(m) = data.workspace_members.get_mut(&key) { m.role = role; }
            user_id
        }
        WsCmd::RemoveMember { user_id, .. } => {
            let key = member_key(ws_id, &user_id);
            let target_role = data.workspace_members.get(&key).map(|m| m.role.clone()).ok_or_else(|| ApiError::not_found("구성원을 찾을 수 없어요."))?;
            if target_role == "owner" { return Err(ApiError::conflict("owner_protected", "소유권을 먼저 이전해주세요.", None)); }
            if user_id != actor.id && my_role != "owner" && target_role == "admin" {
                return Err(ApiError::forbidden("관리자 권한 변경은 소유자만 할 수 있어요."));
            }
            data.workspace_members.remove(&key);
            user_id
        }
        WsCmd::TransferOwner { user_id, .. } => {
            let policy = require_admission(state, &actor.id, now)?;
            if my_role != "owner" { return Err(ApiError::forbidden("소유자만 이전할 수 있어요.")); }
            if actor.id == user_id { return Err(ApiError::conflict("already_owner", "현재 소유자예요.", None)); }
            if state.storage.find_user_by_id(&user_id).filter(|u| u.status == "active").is_none() {
                return Err(ApiError::forbidden("유효한 로그인이 필요해요."));
            }
            let recipient_key = member_key(ws_id, &user_id);
            if !data.workspace_members.contains_key(&recipient_key) { return Err(ApiError::not_found("접근 가능한 워크스페이스가 없어요.")); }
            let owned = data.workspaces.values().filter(|w| w.owner_user_id == user_id).count();
            if owned >= policy.owned_workspaces { return Err(ws_quota("ownedWorkspaces", owned, policy.owned_workspaces)); }
            if let Some(m) = data.workspace_members.get_mut(&member_key(ws_id, &actor.id)) { m.role = "admin".into(); }
            if let Some(m) = data.workspace_members.get_mut(&recipient_key) { m.role = "owner".into(); }
            if let Some(ws) = data.workspaces.get_mut(ws_id) { ws.owner_user_id = user_id.clone(); }
            user_id
        }
        WsCmd::TransferWorkOwner { project_id, user_id, .. } => {
            if actor.id == user_id { return Err(ApiError::conflict("already_owner", "현재 소유자예요.", None)); }
            if state.storage.find_user_by_id(&user_id).filter(|u| u.status == "active").is_none() {
                return Err(ApiError::forbidden("유효한 로그인이 필요해요."));
            }
            if !data.workspace_members.contains_key(&member_key(ws_id, &user_id)) {
                return Err(ApiError::not_found("받는 사람이 이 팀의 구성원이 아니에요."));
            }
            if data.workspace_projects.get(&project_id).map(String::as_str) != Some(ws_id) {
                return Err(ApiError::not_found("이 팀에 연결된 작품이 아니에요."));
            }
            let (work_id, _) = project_work_and_title(data, &project_id).ok_or_else(|| ApiError::not_found("이 팀에 연결된 작품이 아니에요."))?;
            let mut guard = state.creator_studio.inner.write().map_err(|_| database_unavailable_503("creator_studio"))?;
            let work = guard.works.get_mut(&work_id).ok_or_else(|| ApiError::not_found("이 팀에 연결된 작품이 아니에요."))?;
            if work.author_id != actor.id { return Err(ApiError::forbidden("작품 소유자만 소유권을 이전할 수 있어요.")); }
            work.author_id = user_id.clone();
            work.updated_at = now_iso.to_string();
            let collabs = guard.team_members.entry(work_id.clone()).or_default();
            collabs.retain(|m| m.user_id != user_id);
            if let Some(prev) = collabs.iter_mut().find(|m| m.user_id == actor.id) {
                prev.role = "admin".into(); prev.status = "active".into();
                prev.invited_by = user_id; prev.responded_at = Some(now_iso.to_string());
            } else {
                collabs.push(TeamMemberRecord {
                    work_id: work_id.clone(), user_id: actor.id.clone(), role: "admin".into(),
                    status: "active".into(), invited_by: user_id, invited_at: now_iso.to_string(),
                    responded_at: Some(now_iso.to_string()),
                });
            }
            work_id
        }
        WsCmd::AttachProject { project_id, .. } => {
            let policy = require_admission(state, &actor.id, now)?;
            let (work_id, _) = project_work_and_title(data, &project_id).ok_or_else(|| ApiError::not_found("직접 소유한 작품만 연결할 수 있어요."))?;
            let owns = state.creator_studio.inner.read().ok().and_then(|g| g.works.get(&work_id).map(|w| w.author_id == actor.id)).unwrap_or(false);
            if !owns { return Err(ApiError::not_found("직접 소유한 작품만 연결할 수 있어요.")); }
            match data.workspace_projects.get(&project_id).map(String::as_str) {
                Some(other) if other != ws_id => return Err(ApiError::conflict("project_already_attached", "다른 워크스페이스에 연결된 작품이에요.", None)),
                None => {
                    let count = data.workspace_projects.values().filter(|w| w.as_str() == ws_id).count();
                    if count >= policy.projects_per_workspace { return Err(ws_quota("projects", count, policy.projects_per_workspace)); }
                    data.workspace_projects.insert(project_id.clone(), ws_id.to_string());
                }
                Some(_) => {}
            }
            project_id
        }
        WsCmd::DetachProject { project_id, .. } => {
            if data.workspace_projects.get(&project_id).map(String::as_str) == Some(ws_id) {
                data.workspace_projects.remove(&project_id);
            }
            project_id
        }
    };
    Ok((target, extra))
}

fn workspace_command(state: &CoreState, ledger: &Mutex<ProductionCollaborationLedger>, req: &HttpRequest, ctx: &RequestContext, ws_id: &str) -> Result<HttpResponse, ApiError> {
    let actor = resolve_production_actor(state, ctx, "로그인이 필요해요.")?;
    let raw: WsCmd = parse_strict_json(req, BAD_REQ)?;
    let (mutation_id, expected_revision, cmd) = normalize_ws_cmd(raw)?;
    let action_name = format!("workspace.{}", cmd.type_name());
    let canonical = json!({ "workspaceId": ws_id, "command": &cmd });
    let now = now_ms();
    let now_iso = format_iso8601_utc(now);
    let is_transfer_work = matches!(&cmd, WsCmd::TransferWorkOwner { .. });
    let exec = || {
        run_ledger(state, ledger, false, |data| {
            let ws_rev = data.workspaces.get(ws_id).map(|w| w.revision).ok_or_else(|| ApiError::not_found("접근 가능한 워크스페이스가 없어요."))?;
            let my_role = data.workspace_members.get(&member_key(ws_id, &actor.id)).map(|m| m.role.clone()).ok_or_else(|| ApiError::not_found("접근 가능한 워크스페이스가 없어요."))?;
            let leaving = matches!(&cmd, WsCmd::RemoveMember { user_id, .. } if user_id == &actor.id);
            if !is_ws_manager(&my_role) && !leaving && !matches!(&cmd, WsCmd::TransferWorkOwner { .. }) {
                return Err(ApiError::forbidden("관리 권한이 필요해요."));
            }
            if let Some(replay) = check_ws_receipt(data, &actor.id, &mutation_id, &canonical)? { return Ok(replay); }
            if ws_rev != expected_revision {
                return Err(ApiError::conflict("workspace_revision_conflict", "다른 변경이 있어요. 새로고침 후 다시 확인해주세요.", Some(json!({ "currentRevision": ws_rev }))));
            }
            let (target, extra) = apply_ws_cmd(state, data, &actor, ws_id, &my_role, cmd, now, &now_iso)?;
            let revision = {
                let ws = data.workspaces.get_mut(ws_id).ok_or_else(|| ApiError::not_found("접근 가능한 워크스페이스가 없어요."))?;
                ws.revision += 1;
                ws.updated_at = now_iso.clone();
                ws.revision
            };
            let mut out = Map::new();
            out.insert("workspaceId".into(), json!(ws_id));
            out.insert("revision".into(), json!(revision));
            out.extend(extra);
            let result = Value::Object(out);
            record_ws_mutation(data, ws_id, &actor.id, &mutation_id, &canonical, &result, &action_name, &target, revision, &now_iso);
            Ok(result)
        })
    };
    let payload = if is_transfer_work {
        state.journal.run(state, state.creator_studio.as_ref(), false, exec)?
    } else {
        exec()?
    };
    Ok(no_store_json(201, &payload))
}
