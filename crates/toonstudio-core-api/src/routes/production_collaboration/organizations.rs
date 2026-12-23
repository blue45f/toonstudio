#![forbid(unsafe_code)]
//! 제작 협업 조직(`OrganizationController`, 6개 HTTP 라우트 · 10개 도메인 커맨드).

use std::collections::BTreeMap;
use std::sync::Mutex;

use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};

use super::ledger::{
    canonical_digest, cap_receipt_map, is_valid_uuid, no_store_json, now_ms, require_identity,
    resolve_production_actor, IdempotencyReceipt, OrganizationInviteRecord,
    OrganizationMemberRecord, OrganizationNoticeRecord, OrganizationRecord, ProductionActor,
    ProductionCollaborationLedger, WorldviewChangeRecord,
};
use crate::crypto::{
    base64url_encode, format_iso8601_utc, random_bytes, random_uuid_v4, sha256_hex,
};
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::routes::domain_store::run_ledger;
use crate::routes::CoreState;
use crate::security_middleware::{ApiError, RequestContext};

const LIMIT_OWNED_ORGS: usize = 3;
const LIMIT_MEMBERS_PER_ORG: usize = 50;
const LIMIT_LINKED_WORKSPACES: usize = 30;
const LIMIT_NOTICES_PER_ORG: usize = 100;
pub(super) const MAX_REVISION: i64 = 2_147_483_646;
pub(super) const INVITE_TTL_MS: u64 = 7 * 86_400_000;
const BAD_REQ: &str = "요청 형식이 올바르지 않아요.";

pub(crate) fn handle(
    state: &CoreState,
    ledger: &Mutex<ProductionCollaborationLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    segs: &[&str],
) -> Result<Option<HttpResponse>, ApiError> {
    if segs.is_empty() || !segs[0].eq_ignore_ascii_case("organizations") {
        return Ok(None);
    }
    match (&req.method, segs.len()) {
        (HttpMethod::Get | HttpMethod::Head, 1) => list_orgs(state, ledger, ctx).map(Some),
        (HttpMethod::Post, 1) => create_org(state, ledger, req, ctx).map(Some),
        (HttpMethod::Post, 2) if segs[1].eq_ignore_ascii_case("preview-invite") => {
            preview_invite(state, ledger, req, ctx).map(Some)
        }
        (HttpMethod::Post, 2) if segs[1].eq_ignore_ascii_case("accept-invite") => {
            accept_invite(state, ledger, req, ctx).map(Some)
        }
        (HttpMethod::Get | HttpMethod::Head, 2) => {
            org_detail(state, ledger, ctx, &require_identity(segs[1], "organizationId")?).map(Some)
        }
        (HttpMethod::Post, 3) if segs[2].eq_ignore_ascii_case("commands") => {
            org_command(state, ledger, req, ctx, &require_identity(segs[1], "organizationId")?).map(Some)
        }
        _ => Ok(None),
    }
}

// ── 형제 모듈 공용 검증 · 멱등성 · 표시 · 토큰 유틸리티 ──────────────────────

pub(super) fn quota_err(resource: &str, current: usize, limit: usize, message: &str) -> ApiError {
    ApiError::new(429, json!({
        "statusCode": 429, "error": "Too Many Requests", "code": "usage_limit_reached",
        "resource": resource, "current": current, "limit": limit, "message": message,
    }))
}

pub(super) fn user_display_name(state: &CoreState, user_id: &str) -> String {
    state.storage.find_user_by_id(user_id)
        .and_then(|u| u.name)
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "구성원".to_string())
}

pub(super) fn inviter_display_name(state: &CoreState, invited_by: &str, fallback: &str) -> String {
    state.storage.find_user_by_id(invited_by)
        .and_then(|u| u.name)
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .or_else(|| { let fb = fallback.trim(); (!fb.is_empty()).then(|| fb.to_string()) })
        .unwrap_or_else(|| "구성원".to_string())
}

pub(super) fn parse_strict_json<T: DeserializeOwned>(req: &HttpRequest, msg: &str) -> Result<T, ApiError> {
    serde_json::from_slice(&req.body).map_err(|_| ApiError::bad_request(msg))
}

pub(super) fn trim_bounded(raw: &str, min: usize, max: usize, msg: &str) -> Result<String, ApiError> {
    let t = raw.trim();
    let len = t.chars().count();
    if len < min || len > max { return Err(ApiError::bad_request(msg)); }
    Ok(t.to_string())
}

pub(super) fn check_uuid(raw: &str, msg: &str) -> Result<String, ApiError> {
    let t = raw.trim();
    if !is_valid_uuid(t) { return Err(ApiError::bad_request(msg)); }
    Ok(t.to_ascii_lowercase())
}

pub(super) fn check_ver(mid: &mut String, rev: &mut i64, msg: &str) -> Result<(String, i64), ApiError> {
    *mid = check_uuid(mid, msg)?;
    if !(0..=MAX_REVISION).contains(rev) { return Err(ApiError::bad_request(msg)); }
    Ok((mid.clone(), *rev))
}

pub(super) fn normalize_email(raw: &str, msg: &str) -> Result<String, ApiError> {
    let email = raw.trim().to_ascii_lowercase();
    if email.is_empty() || email.len() > 320 || email.bytes().any(|b| b <= 0x20 || b >= 0x7f) {
        return Err(ApiError::bad_request(msg));
    }
    let mut parts = email.split('@');
    let (Some(local), Some(domain), None) = (parts.next(), parts.next(), parts.next()) else {
        return Err(ApiError::bad_request(msg));
    };
    if local.is_empty() || local.len() > 64 || domain.len() < 3
        || domain.starts_with('.') || domain.ends_with('.') || domain.contains("..") || !domain.contains('.')
    {
        return Err(ApiError::bad_request(msg));
    }
    Ok(email)
}

pub(super) fn validate_invite_token(raw: &str, msg: &str) -> Result<String, ApiError> {
    if raw.len() != 43 || !raw.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-') {
        return Err(ApiError::bad_request(msg));
    }
    Ok(raw.to_string())
}

pub(super) fn generate_invite_token() -> Result<String, ApiError> {
    let bytes = random_bytes(32)
        .map_err(|_| ApiError::new(500, json!({ "message": "초대 토큰을 생성하지 못했어요." })))?;
    Ok(base64url_encode(&bytes))
}

pub(super) fn save_receipt(
    map: &mut BTreeMap<String, IdempotencyReceipt>,
    actor_id: &str,
    mutation_id: &str,
    canonical_req: &Value,
    response: &Value,
    now_iso: &str,
) {
    let mut safe = response.clone();
    if let Value::Object(ref mut obj) = safe { obj.remove("token"); }
    cap_receipt_map(map);
    map.insert(format!("{actor_id}:{mutation_id}"), IdempotencyReceipt {
        request_digest: canonical_digest(canonical_req),
        response: safe,
        created_at: now_iso.to_string(),
    });
}

// ── 조직 도메인 규칙 & DTO ──────────────────────────────────────────────────

fn is_org_manager(role: &str) -> bool { matches!(role, "owner" | "admin") }
fn member_key(org_id: &str, user_id: &str) -> String { format!("{org_id}:{user_id}") }

fn org_role_can(role: &str, action: &str) -> bool {
    match action {
        "edit-profile" | "manage-links" => matches!(role, "owner" | "admin"),
        "post-notice" => matches!(role, "owner" | "admin" | "manager"),
        "view-rollup" => matches!(role, "owner" | "admin" | "manager" | "member"),
        _ => false,
    }
}

fn org_quota(resource: &str, current: usize, limit: usize) -> ApiError {
    quota_err(resource, current, limit, "이용 한도에 도달했어요. 사용 중인 항목을 정리한 뒤 다시 시도해주세요.")
}

fn pending_count(data: &ProductionCollaborationLedger, org_id: &str, now: u64) -> usize {
    data.org_invites.values()
        .filter(|i| i.organization_id == org_id && i.revoked_at.is_none() && i.accepted_at.is_none() && i.expires_at_ms > now)
        .count()
}

fn member_count(data: &ProductionCollaborationLedger, org_id: &str) -> usize {
    data.org_members.values().filter(|m| m.organization_id == org_id).count()
}

fn org_summary(data: &ProductionCollaborationLedger, org: &OrganizationRecord, role: &str, now: u64) -> Value {
    json!({
        "id": org.id, "name": org.name, "kind": org.kind, "description": org.description,
        "ownerUserId": org.owner_user_id, "revision": org.revision, "role": role,
        "createdAt": org.created_at, "updatedAt": org.updated_at,
        "memberCount": member_count(data, &org.id),
        "pendingInvites": if is_org_manager(role) { pending_count(data, &org.id, now) } else { 0 },
        "linkedWorkspaceCount": if role == "guest" { 0 } else { data.org_linked_workspaces.get(&org.id).map_or(0, Vec::len) },
    })
}

fn check_org_receipt(
    data: &ProductionCollaborationLedger,
    actor_id: &str,
    mutation_id: &str,
    canonical_req: &Value,
) -> Result<Option<Value>, ApiError> {
    let Some(receipt) = data.org_receipts.get(&format!("{actor_id}:{mutation_id}")) else {
        return Ok(None);
    };
    let receipt_org = receipt.response.get("organizationId").and_then(Value::as_str).unwrap_or("");
    if !data.org_members.contains_key(&member_key(receipt_org, actor_id)) || !data.organizations.contains_key(receipt_org) {
        return Err(ApiError::not_found("접근 가능한 조직이 없어요."));
    }
    if receipt.request_digest != canonical_digest(canonical_req) {
        return Err(ApiError::conflict("idempotency_key_reuse", "같은 요청 ID의 내용이 달라요.", None));
    }
    Ok(Some(receipt.response.clone()))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct CreateOrgBody { mutation_id: String, name: String, kind: String, #[serde(default)] description: String }

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct PreviewInviteBody { token: String }

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct AcceptInviteBody { mutation_id: String, token: String }

#[derive(Deserialize, Serialize)]
#[serde(tag = "type", rename_all = "kebab-case", deny_unknown_fields)]
enum OrgCmd {
    #[serde(rename_all = "camelCase")]
    UpdateProfile { mutation_id: String, expected_revision: i64, name: String, kind: String, #[serde(default)] description: String },
    #[serde(rename_all = "camelCase")]
    LinkWorkspace { mutation_id: String, expected_revision: i64, workspace_id: String },
    #[serde(rename_all = "camelCase")]
    UnlinkWorkspace { mutation_id: String, expected_revision: i64, workspace_id: String },
    #[serde(rename_all = "camelCase")]
    PostNotice { mutation_id: String, expected_revision: i64, body: String },
    #[serde(rename_all = "camelCase")]
    DeleteNotice { mutation_id: String, expected_revision: i64, notice_id: String },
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
}

fn validate_kind(raw: &str) -> Result<String, ApiError> {
    match raw { "company" | "studio" | "team-circle" => Ok(raw.to_string()), _ => Err(ApiError::bad_request(BAD_REQ)) }
}

fn validate_role(raw: &str) -> Result<String, ApiError> {
    match raw { "admin" | "manager" | "member" | "guest" => Ok(raw.to_string()), _ => Err(ApiError::bad_request(BAD_REQ)) }
}

fn normalize_cmd(mut cmd: OrgCmd) -> Result<(String, i64, OrgCmd), ApiError> {
    let (mid, rev) = match &mut cmd {
        OrgCmd::UpdateProfile { mutation_id, expected_revision, name, kind, description } => {
            let v = check_ver(mutation_id, expected_revision, BAD_REQ)?;
            *name = trim_bounded(name, 1, 40, BAD_REQ)?;
            *kind = validate_kind(kind)?;
            *description = trim_bounded(description, 0, 200, BAD_REQ)?;
            v
        }
        OrgCmd::LinkWorkspace { mutation_id, expected_revision, workspace_id }
        | OrgCmd::UnlinkWorkspace { mutation_id, expected_revision, workspace_id } => {
            let v = check_ver(mutation_id, expected_revision, BAD_REQ)?;
            *workspace_id = require_identity(workspace_id, "workspaceId")?;
            v
        }
        OrgCmd::PostNotice { mutation_id, expected_revision, body } => {
            let v = check_ver(mutation_id, expected_revision, BAD_REQ)?;
            *body = trim_bounded(body, 1, 300, BAD_REQ)?;
            v
        }
        OrgCmd::DeleteNotice { mutation_id, expected_revision, notice_id } => {
            let v = check_ver(mutation_id, expected_revision, BAD_REQ)?;
            *notice_id = require_identity(notice_id, "noticeId")?;
            v
        }
        OrgCmd::Invite { mutation_id, expected_revision, email, role } => {
            let v = check_ver(mutation_id, expected_revision, BAD_REQ)?;
            *email = normalize_email(email, BAD_REQ)?;
            *role = validate_role(role)?;
            v
        }
        OrgCmd::RevokeInvite { mutation_id, expected_revision, invitation_id } => {
            let v = check_ver(mutation_id, expected_revision, BAD_REQ)?;
            *invitation_id = require_identity(invitation_id, "invitationId")?;
            v
        }
        OrgCmd::ChangeMemberRole { mutation_id, expected_revision, user_id, role } => {
            let v = check_ver(mutation_id, expected_revision, BAD_REQ)?;
            *user_id = require_identity(user_id, "userId")?;
            *role = validate_role(role)?;
            v
        }
        OrgCmd::RemoveMember { mutation_id, expected_revision, user_id }
        | OrgCmd::TransferOwner { mutation_id, expected_revision, user_id } => {
            let v = check_ver(mutation_id, expected_revision, BAD_REQ)?;
            *user_id = require_identity(user_id, "userId")?;
            v
        }
    };
    Ok((mid, rev, cmd))
}

fn surface_action(cmd: &OrgCmd) -> Option<&'static str> {
    match cmd {
        OrgCmd::UpdateProfile { .. } => Some("edit-profile"),
        OrgCmd::LinkWorkspace { .. } | OrgCmd::UnlinkWorkspace { .. } => Some("manage-links"),
        OrgCmd::PostNotice { .. } | OrgCmd::DeleteNotice { .. } => Some("post-notice"),
        _ => None,
    }
}

// ── 6개 HTTP 핸들러 ─────────────────────────────────────────────────────────

fn list_orgs(state: &CoreState, ledger: &Mutex<ProductionCollaborationLedger>, ctx: &RequestContext) -> Result<HttpResponse, ApiError> {
    let actor = resolve_production_actor(state, ctx, "로그인이 필요해요.")?;
    let now = now_ms();
    let payload = run_ledger(state, ledger, true, |data| {
        let mut rows: Vec<(&OrganizationRecord, &str)> = data.org_members.values()
            .filter(|m| m.user_id == actor.id)
            .filter_map(|m| data.organizations.get(&m.organization_id).map(|o| (o, m.role.as_str())))
            .collect();
        rows.sort_by(|(a, _), (b, _)| b.created_at.cmp(&a.created_at).then_with(|| a.id.cmp(&b.id)));
        rows.truncate(100);
        let organizations: Vec<Value> = rows.into_iter().map(|(o, r)| org_summary(data, o, r, now)).collect();
        Ok(json!({ "organizations": organizations }))
    })?;
    Ok(no_store_json(200, &payload))
}

fn create_org(state: &CoreState, ledger: &Mutex<ProductionCollaborationLedger>, req: &HttpRequest, ctx: &RequestContext) -> Result<HttpResponse, ApiError> {
    let actor = resolve_production_actor(state, ctx, "로그인이 필요해요.")?;
    let body: CreateOrgBody = parse_strict_json(req, BAD_REQ)?;
    let mutation_id = check_uuid(&body.mutation_id, BAD_REQ)?;
    let name = trim_bounded(&body.name, 1, 40, BAD_REQ)?;
    let kind = validate_kind(&body.kind)?;
    let description = trim_bounded(&body.description, 0, 200, BAD_REQ)?;
    let canonical = json!({ "type": "create", "mutationId": mutation_id, "name": name, "kind": kind, "description": description });
    let now_iso = format_iso8601_utc(now_ms());
    let payload = run_ledger(state, ledger, false, |data| {
        if let Some(replay) = check_org_receipt(data, &actor.id, &mutation_id, &canonical)? { return Ok(replay); }
        let owned = data.organizations.values().filter(|o| o.owner_user_id == actor.id).count();
        if owned >= LIMIT_OWNED_ORGS { return Err(org_quota("ownedOrganizations", owned, LIMIT_OWNED_ORGS)); }
        let org_id = format!("org_{}", random_uuid_v4());
        data.organizations.insert(org_id.clone(), OrganizationRecord {
            id: org_id.clone(), name, kind, description, owner_user_id: actor.id.clone(),
            revision: 0, created_at: now_iso.clone(), updated_at: now_iso.clone(),
        });
        data.org_members.insert(member_key(&org_id, &actor.id), OrganizationMemberRecord {
            organization_id: org_id.clone(), user_id: actor.id.clone(), role: "owner".into(), joined_at: now_iso.clone(),
        });
        let result = json!({ "organizationId": org_id, "revision": 0 });
        save_receipt(&mut data.org_receipts, &actor.id, &mutation_id, &canonical, &result, &now_iso);
        Ok(result)
    })?;
    Ok(no_store_json(201, &payload))
}

fn preview_invite(state: &CoreState, ledger: &Mutex<ProductionCollaborationLedger>, req: &HttpRequest, ctx: &RequestContext) -> Result<HttpResponse, ApiError> {
    let actor = resolve_production_actor(state, ctx, "로그인이 필요해요.")?;
    let body: PreviewInviteBody = parse_strict_json(req, BAD_REQ)?;
    let token = validate_invite_token(&body.token, BAD_REQ)?;
    if !actor.email_verified || actor.email.is_empty() {
        return Err(ApiError::forbidden("초대받은 이메일의 인증이 필요해요."));
    }
    let token_hash = sha256_hex(token.as_bytes());
    let now = now_ms();
    let payload = run_ledger(state, ledger, true, |data| {
        let inv = data.org_invites.values()
            .find(|i| i.token_hash == token_hash && i.revoked_at.is_none() && i.expires_at_ms > now && i.email.eq_ignore_ascii_case(&actor.email))
            .ok_or_else(|| ApiError::not_found("사용 가능한 초대가 없어요. 초대받은 이메일로 로그인해주세요."))?;
        let org = data.organizations.get(&inv.organization_id)
            .ok_or_else(|| ApiError::not_found("사용 가능한 초대가 없어요. 초대받은 이메일로 로그인해주세요."))?;
        Ok(json!({
            "organizationId": inv.organization_id, "organizationName": org.name, "kind": org.kind,
            "role": inv.role, "inviterName": inviter_display_name(state, &inv.invited_by, &inv.inviter_name),
            "expiresAt": inv.expires_at, "alreadyAccepted": inv.accepted_at.is_some(),
            "alreadyMember": data.org_members.contains_key(&member_key(&inv.organization_id, &actor.id)),
        }))
    })?;
    Ok(no_store_json(201, &payload))
}

fn accept_invite(state: &CoreState, ledger: &Mutex<ProductionCollaborationLedger>, req: &HttpRequest, ctx: &RequestContext) -> Result<HttpResponse, ApiError> {
    let actor = resolve_production_actor(state, ctx, "로그인이 필요해요.")?;
    let body: AcceptInviteBody = parse_strict_json(req, BAD_REQ)?;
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
        if let Some(replay) = check_org_receipt(data, &actor.id, &mutation_id, &canonical)? { return Ok(replay); }
        let inv_id = data.org_invites.values()
            .find(|i| i.token_hash == token_hash && i.revoked_at.is_none() && i.expires_at_ms > now && i.email.eq_ignore_ascii_case(&actor.email))
            .map(|i| i.id.clone())
            .ok_or_else(|| ApiError::not_found("사용 가능한 초대가 없어요. 초대받은 이메일로 로그인해주세요."))?;
        let (org_id, inv_role, was_accepted) = {
            let inv = &data.org_invites[&inv_id];
            (inv.organization_id.clone(), inv.role.clone(), inv.accepted_at.is_some())
        };
        if !data.organizations.contains_key(&org_id) {
            return Err(ApiError::not_found("사용 가능한 초대가 없어요."));
        }
        let mem_key = member_key(&org_id, &actor.id);
        let already = data.org_members.contains_key(&mem_key);
        if was_accepted && !already { return Err(ApiError::not_found("이미 사용된 초대예요.")); }
        if !already {
            let cap = member_count(data, &org_id) + pending_count(data, &org_id, now);
            if cap > LIMIT_MEMBERS_PER_ORG { return Err(org_quota("members", cap, LIMIT_MEMBERS_PER_ORG)); }
            data.org_members.insert(mem_key, OrganizationMemberRecord {
                organization_id: org_id.clone(), user_id: actor.id.clone(), role: inv_role, joined_at: now_iso.clone(),
            });
        }
        if let Some(inv) = data.org_invites.get_mut(&inv_id) {
            if inv.accepted_at.is_none() {
                inv.accepted_at = Some(now_iso.clone());
                inv.accepted_by = Some(actor.id.clone());
            }
        }
        let org = data.organizations.get_mut(&org_id).ok_or_else(|| ApiError::not_found("사용 가능한 초대가 없어요."))?;
        if !was_accepted { org.revision += 1; }
        org.updated_at = now_iso.clone();
        let result = json!({ "organizationId": org_id, "revision": org.revision });
        save_receipt(&mut data.org_receipts, &actor.id, &mutation_id, &canonical, &result, &now_iso);
        Ok(result)
    })?;
    Ok(no_store_json(201, &payload))
}

fn org_detail(state: &CoreState, ledger: &Mutex<ProductionCollaborationLedger>, ctx: &RequestContext, org_id: &str) -> Result<HttpResponse, ApiError> {
    let actor = resolve_production_actor(state, ctx, "로그인이 필요해요.")?;
    let now = now_ms();
    let payload = run_ledger(state, ledger, true, |data| {
        let org = data.organizations.get(org_id).ok_or_else(|| ApiError::not_found("접근 가능한 조직이 없어요."))?;
        let me = data.org_members.get(&member_key(org_id, &actor.id)).ok_or_else(|| ApiError::not_found("접근 가능한 조직이 없어요."))?;
        let can_view = org_role_can(&me.role, "view-rollup");
        let members: Vec<Value> = if !can_view { Vec::new() } else {
            let mut list: Vec<&OrganizationMemberRecord> = data.org_members.values().filter(|m| m.organization_id == org_id).collect();
            list.sort_by(|a, b| a.joined_at.cmp(&b.joined_at).then_with(|| a.user_id.cmp(&b.user_id)));
            list.into_iter().map(|m| json!({ "userId": m.user_id, "displayName": user_display_name(state, &m.user_id), "role": m.role, "joinedAt": m.joined_at })).collect()
        };
        let invites: Vec<Value> = if !is_org_manager(&me.role) { Vec::new() } else {
            let mut list: Vec<&OrganizationInviteRecord> = data.org_invites.values()
                .filter(|i| i.organization_id == org_id && i.revoked_at.is_none() && i.accepted_at.is_none() && i.expires_at_ms > now).collect();
            list.sort_by(|a, b| a.created_at.cmp(&b.created_at).then_with(|| a.id.cmp(&b.id)));
            list.into_iter().map(|i| json!({ "id": i.id, "email": i.email, "role": i.role, "expiresAt": i.expires_at })).collect()
        };
        let notices: Vec<Value> = if !can_view { Vec::new() } else {
            let mut list: Vec<(usize, &OrganizationNoticeRecord)> = data.org_notices.get(org_id).map(|v| v.iter().enumerate().collect()).unwrap_or_default();
            list.sort_by(|(ia, a), (ib, b)| b.created_at.cmp(&a.created_at).then_with(|| ib.cmp(ia)));
            list.truncate(LIMIT_NOTICES_PER_ORG);
            list.into_iter().map(|(_, n)| json!({ "id": n.id, "body": n.body, "authorName": user_display_name(state, &n.author_user_id), "createdAt": n.created_at })).collect()
        };
        let linked = if can_view { data.org_linked_workspaces.get(org_id).cloned().unwrap_or_default() } else { Vec::new() };
        Ok(json!({
            "organization": org_summary(data, org, &me.role, now),
            "members": members, "invites": invites, "notices": notices, "linkedWorkspaceIds": linked,
        }))
    })?;
    Ok(no_store_json(200, &payload))
}

#[allow(clippy::too_many_arguments)]
fn apply_org_cmd(
    state: &CoreState,
    data: &mut ProductionCollaborationLedger,
    actor: &ProductionActor,
    org_id: &str,
    my_role: &str,
    cmd: OrgCmd,
    now: u64,
    now_iso: &str,
) -> Result<Map<String, Value>, ApiError> {
    let mut extra = Map::new();
    match cmd {
        OrgCmd::UpdateProfile { name, kind, description, .. } => {
            if let Some(org) = data.organizations.get_mut(org_id) {
                org.name = name; org.kind = kind; org.description = description;
            }
        }
        OrgCmd::LinkWorkspace { workspace_id, .. } => {
            if !data.workspace_members.contains_key(&format!("{workspace_id}:{}", actor.id)) {
                return Err(ApiError::not_found("연결할 수 있는 팀이 없어요."));
            }
            let links = data.org_linked_workspaces.entry(org_id.to_string()).or_default();
            if !links.iter().any(|w| w == &workspace_id) {
                if links.len() >= LIMIT_LINKED_WORKSPACES {
                    return Err(org_quota("linkedWorkspaces", links.len(), LIMIT_LINKED_WORKSPACES));
                }
                links.push(workspace_id);
            }
        }
        OrgCmd::UnlinkWorkspace { workspace_id, .. } => {
            if let Some(links) = data.org_linked_workspaces.get_mut(org_id) { links.retain(|w| w != &workspace_id); }
        }
        OrgCmd::PostNotice { body, .. } => {
            let count = data.org_notices.get(org_id).map_or(0, Vec::len);
            if count >= LIMIT_NOTICES_PER_ORG { return Err(org_quota("notices", count, LIMIT_NOTICES_PER_ORG)); }
            let notice_id = format!("ntc_{}", random_uuid_v4());
            data.org_notices.entry(org_id.to_string()).or_default().push(OrganizationNoticeRecord {
                id: notice_id.clone(), organization_id: org_id.to_string(),
                author_user_id: actor.id.clone(), body, created_at: now_iso.to_string(),
            });
            extra.insert("noticeId".into(), json!(notice_id));
        }
        OrgCmd::DeleteNotice { notice_id, .. } => {
            let list = data.org_notices.get_mut(org_id).ok_or_else(|| ApiError::not_found("공지를 찾을 수 없어요."))?;
            let before = list.len();
            list.retain(|n| n.id != notice_id);
            if list.len() == before { return Err(ApiError::not_found("공지를 찾을 수 없어요.")); }
        }
        OrgCmd::Invite { email, role, .. } => {
            if my_role != "owner" && role == "admin" {
                return Err(ApiError::forbidden("운영 관리자 초대는 대표만 할 수 있어요."));
            }
            let already = data.org_members.values().any(|m| {
                m.organization_id == org_id && state.storage.find_user_by_id(&m.user_id).is_some_and(|u| u.email.eq_ignore_ascii_case(&email))
            });
            if already { return Err(ApiError::conflict("already_member", "이미 참여한 구성원이에요.", None)); }
            for inv in data.org_invites.values_mut() {
                if inv.organization_id == org_id && inv.revoked_at.is_none() && inv.accepted_at.is_none()
                    && (inv.expires_at_ms <= now || inv.email.eq_ignore_ascii_case(&email))
                {
                    inv.revoked_at = Some(now_iso.to_string());
                }
            }
            let cap = member_count(data, org_id) + pending_count(data, org_id, now);
            if cap >= LIMIT_MEMBERS_PER_ORG { return Err(org_quota("members", cap, LIMIT_MEMBERS_PER_ORG)); }
            let token = generate_invite_token()?;
            let invitation_id = format!("inv_{}", random_uuid_v4());
            let expires_at_ms = now + INVITE_TTL_MS;
            let expires_at = format_iso8601_utc(expires_at_ms);
            data.org_invites.insert(invitation_id.clone(), OrganizationInviteRecord {
                id: invitation_id.clone(), organization_id: org_id.to_string(), email, role,
                token_hash: sha256_hex(token.as_bytes()), invited_by: actor.id.clone(),
                inviter_name: actor.name.clone(), expires_at: expires_at.clone(), expires_at_ms,
                accepted_at: None, accepted_by: None, revoked_at: None, created_at: now_iso.to_string(),
            });
            extra.insert("invitationId".into(), json!(invitation_id));
            extra.insert("token".into(), json!(token));
            extra.insert("expiresAt".into(), json!(expires_at));
            extra.insert("delivery".into(), json!("manual-link"));
        }
        OrgCmd::RevokeInvite { invitation_id, .. } => {
            if let Some(inv) = data.org_invites.get_mut(&invitation_id) {
                if inv.organization_id == org_id && inv.accepted_at.is_none() { inv.revoked_at = Some(now_iso.to_string()); }
            }
        }
        OrgCmd::ChangeMemberRole { user_id, role, .. } => {
            let key = member_key(org_id, &user_id);
            let target_role = data.org_members.get(&key).map(|m| m.role.clone())
                .ok_or_else(|| ApiError::not_found("구성원을 찾을 수 없어요."))?;
            if target_role == "owner" { return Err(ApiError::conflict("owner_protected", "대표 권한을 먼저 이전해주세요.", None)); }
            if my_role != "owner" && (target_role == "admin" || role == "admin") {
                return Err(ApiError::forbidden("운영 관리자 권한 변경은 대표만 할 수 있어요."));
            }
            if let Some(m) = data.org_members.get_mut(&key) { m.role = role; }
        }
        OrgCmd::RemoveMember { user_id, .. } => {
            let key = member_key(org_id, &user_id);
            let target_role = data.org_members.get(&key).map(|m| m.role.clone())
                .ok_or_else(|| ApiError::not_found("구성원을 찾을 수 없어요."))?;
            if target_role == "owner" { return Err(ApiError::conflict("owner_protected", "대표 권한을 먼저 이전해주세요.", None)); }
            if user_id != actor.id && my_role != "owner" && target_role == "admin" {
                return Err(ApiError::forbidden("운영 관리자 권한 변경은 대표만 할 수 있어요."));
            }
            data.org_members.remove(&key);
            let removed_name = user_display_name(state, &user_id);
            let summary = format!("구성원 “{removed_name}”의 세계관 접근이 회수됐어요.");
            let wv_ids: Vec<String> = data.worldviews.values().filter(|w| w.organization_id == org_id).map(|w| w.id.clone()).collect();
            for wv_id in wv_ids {
                data.worldview_changes.entry(wv_id.clone()).or_default().push(WorldviewChangeRecord {
                    id: format!("chg_{}", random_uuid_v4()), worldview_id: wv_id,
                    actor_user_id: actor.id.clone(), action: "member-access-revoked".into(),
                    summary: summary.clone(), payload: json!({ "removedUserId": user_id }),
                    approved_by: None, approved_at: None, created_at: now_iso.to_string(),
                });
            }
        }
        OrgCmd::TransferOwner { user_id, .. } => {
            if my_role != "owner" { return Err(ApiError::forbidden("대표만 이전할 수 있어요.")); }
            if actor.id == user_id { return Err(ApiError::conflict("already_owner", "현재 대표예요.", None)); }
            if state.storage.find_user_by_id(&user_id).filter(|u| u.status == "active").is_none() {
                return Err(ApiError::forbidden("유효한 로그인이 필요해요."));
            }
            let recipient_key = member_key(org_id, &user_id);
            if !data.org_members.contains_key(&recipient_key) { return Err(ApiError::not_found("접근 가능한 조직이 없어요.")); }
            let owned = data.organizations.values().filter(|o| o.owner_user_id == user_id).count();
            if owned >= LIMIT_OWNED_ORGS { return Err(org_quota("ownedOrganizations", owned, LIMIT_OWNED_ORGS)); }
            if let Some(m) = data.org_members.get_mut(&member_key(org_id, &actor.id)) { m.role = "admin".into(); }
            if let Some(m) = data.org_members.get_mut(&recipient_key) { m.role = "owner".into(); }
            if let Some(org) = data.organizations.get_mut(org_id) { org.owner_user_id = user_id; }
        }
    }
    Ok(extra)
}

fn org_command(state: &CoreState, ledger: &Mutex<ProductionCollaborationLedger>, req: &HttpRequest, ctx: &RequestContext, org_id: &str) -> Result<HttpResponse, ApiError> {
    let actor = resolve_production_actor(state, ctx, "로그인이 필요해요.")?;
    let raw: OrgCmd = parse_strict_json(req, BAD_REQ)?;
    let (mutation_id, expected_revision, cmd) = normalize_cmd(raw)?;
    let canonical = json!({ "organizationId": org_id, "command": &cmd });
    let now = now_ms();
    let now_iso = format_iso8601_utc(now);
    let payload = run_ledger(state, ledger, false, |data| {
        let org_rev = data.organizations.get(org_id).map(|o| o.revision).ok_or_else(|| ApiError::not_found("접근 가능한 조직이 없어요."))?;
        let my_role = data.org_members.get(&member_key(org_id, &actor.id)).map(|m| m.role.clone()).ok_or_else(|| ApiError::not_found("접근 가능한 조직이 없어요."))?;
        let leaving = matches!(&cmd, OrgCmd::RemoveMember { user_id, .. } if user_id == &actor.id);
        if let Some(action) = surface_action(&cmd) {
            if !org_role_can(&my_role, action) { return Err(ApiError::forbidden("조직 역할 권한이 부족해요.")); }
        } else if !leaving && !is_org_manager(&my_role) {
            return Err(ApiError::forbidden("구성원 관리 권한이 필요해요."));
        }
        if let Some(replay) = check_org_receipt(data, &actor.id, &mutation_id, &canonical)? { return Ok(replay); }
        if org_rev != expected_revision {
            return Err(ApiError::conflict("organization_revision_conflict", "다른 변경이 있어요. 새로고침 후 다시 확인해주세요.", Some(json!({ "currentRevision": org_rev }))));
        }
        let extra = apply_org_cmd(state, data, &actor, org_id, &my_role, cmd, now, &now_iso)?;
        let org = data.organizations.get_mut(org_id).ok_or_else(|| ApiError::not_found("접근 가능한 조직이 없어요."))?;
        org.revision += 1;
        org.updated_at = now_iso.clone();
        let mut out = Map::new();
        out.insert("organizationId".into(), json!(org_id));
        out.insert("revision".into(), json!(org.revision));
        out.extend(extra);
        let result = Value::Object(out);
        save_receipt(&mut data.org_receipts, &actor.id, &mutation_id, &canonical, &result, &now_iso);
        Ok(result)
    })?;
    Ok(no_store_json(201, &payload))
}
