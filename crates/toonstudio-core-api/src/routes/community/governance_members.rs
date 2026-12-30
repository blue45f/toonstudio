#![forbid(unsafe_code)]
//! 카페 회원 목록·역할 변경·소유권 이전·가입 요청 관리 핸들러(5개 라우트).

use std::net::IpAddr;
use std::sync::Mutex;

use serde_json::{json, Value};

use super::cafe_access::{
    effective_viewer_role, is_actively_banned, project_cafe, push_moderation_log, require_cafe,
    require_manage_role, require_moderate_role, viewer_state_for_cafe, ModLogInput,
};
use super::types::{
    role_rank, CommunityAttachmentRuntime, CommunityCafeJoinRequestRecord,
    CommunityCafeMemberRecord, CommunityLedger, COMMUNITY_CAFE_ROLES, MAX_JOIN_MESSAGE,
};
use super::{
    clean_inline, clean_multiline, conflict_msg, enforce_community_rate_limit, no_store_json,
    parse_body_object_lenient, require_user_401, value_as_string, RateLimitRule,
};
use crate::crypto::{
    constant_time_eq, format_iso8601_utc, random_uuid_v4, sha256_hex, unix_timestamp_ms,
};
use crate::http_types::{HttpRequest, HttpResponse};
use crate::routes::domain_store::run_ledger;
use crate::routes::domain_users::Profiles;
use crate::routes::CoreState;
use crate::security_middleware::{ApiError, RequestContext};

const CAFE_JOIN_LIMIT: usize = 30;
const CAFE_JOIN_WINDOW_MS: u64 = 10 * 60_000;

fn role_order(role: &str) -> u8 {
    match role {
        "owner" => 1,
        "admin" => 2,
        "moderator" => 3,
        _ => 4,
    }
}

fn project_member(m: &CommunityCafeMemberRecord, profiles: &Profiles) -> Value {
    let profile = profiles.get(&m.user_id);
    json!({
        "userId": m.user_id,
        "name": profile.and_then(|p| p.name.as_deref()).unwrap_or("알 수 없음"),
        "avatar": profile.and_then(|p| p.avatar.as_deref()),
        "role": m.role,
        "joinedAt": format_iso8601_utc(m.joined_at_ms),
    })
}

fn project_join_request(r: &CommunityCafeJoinRequestRecord, profiles: &Profiles) -> Value {
    let profile = profiles.get(&r.user_id);
    json!({
        "id": r.id,
        "userId": r.user_id,
        "userName": profile.and_then(|p| p.name.as_deref()).unwrap_or("알 수 없음"),
        "userAvatar": profile.and_then(|p| p.avatar.as_deref()),
        "message": r.message,
        "status": r.status,
        "reviewedBy": r.reviewed_by,
        "reviewedAt": r.reviewed_at_ms.map(format_iso8601_utc),
        "createdAt": format_iso8601_utc(r.created_at_ms),
        "updatedAt": format_iso8601_utc(r.updated_at_ms),
    })
}

pub(super) fn handle_list_members(
    state: &CoreState,
    ledger: &Mutex<CommunityLedger>,
    ctx: &RequestContext,
    slug: &str,
) -> Result<HttpResponse, ApiError> {
    let actor_id = require_user_401(ctx)?;
    let now_ms = unix_timestamp_ms();
    let out = run_ledger(state, ledger, true, |data| {
        let (cafe, _) = require_moderate_role(data, slug, &actor_id, now_ms)?;
        let mut members: Vec<&CommunityCafeMemberRecord> = data
            .cafe_members
            .iter()
            .filter(|m| m.cafe_id == cafe.id)
            .collect();
        members.sort_by(|a, b| {
            role_order(&a.role)
                .cmp(&role_order(&b.role))
                .then_with(|| a.joined_at_ms.cmp(&b.joined_at_ms))
        });
        members.truncate(1_000);
        let ids: Vec<&str> = members.iter().map(|m| m.user_id.as_str()).collect();
        let profiles = state.domain_profiles(ids, false)?;
        let items: Vec<Value> = members
            .into_iter()
            .map(|m| project_member(m, &profiles))
            .collect();
        Ok(Value::Array(items))
    })?;
    Ok(no_store_json(200, &out))
}

pub(super) fn handle_update_member_role(
    state: &CoreState,
    ledger: &Mutex<CommunityLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    slug: &str,
    target_user_id: &str,
) -> Result<HttpResponse, ApiError> {
    let actor_id = require_user_401(ctx)?;
    let body_map = parse_body_object_lenient(req);
    let next_role = value_as_string(body_map.get("role"));
    let now_ms = unix_timestamp_ms();

    let out = run_ledger(state, ledger, false, |data| {
        let (cafe, actor_role) = require_manage_role(data, slug, &actor_id, now_ms)?;
        let cafe_id = cafe.id.clone();
        if !COMMUNITY_CAFE_ROLES.contains(&next_role.as_str()) {
            return Err(ApiError::bad_request("지원하지 않는 역할이에요."));
        }
        if next_role == "owner" {
            return Err(ApiError::bad_request("소유권 이전 기능을 사용해 주세요."));
        }
        if target_user_id == actor_id {
            return Err(conflict_msg("자신의 역할은 직접 변경할 수 없어요."));
        }
        let target_idx = data
            .cafe_members
            .iter()
            .position(|m| m.cafe_id == cafe_id && m.user_id == target_user_id)
            .ok_or_else(|| ApiError::not_found("회원을 찾을 수 없어요."))?;
        let target_role = data.cafe_members[target_idx].role.clone();
        if target_role == "owner" {
            return Err(ApiError::forbidden(
                "소유자의 역할은 소유권 이전으로만 변경할 수 있어요.",
            ));
        }
        if actor_role != "owner" && (target_role == "admin" || next_role == "admin") {
            return Err(ApiError::forbidden(
                "관리자 역할은 소유자만 변경할 수 있어요.",
            ));
        }
        if role_rank(Some(&actor_role)) <= role_rank(Some(&target_role)) {
            return Err(ApiError::forbidden(
                "자신과 같거나 높은 역할의 회원은 변경할 수 없어요.",
            ));
        }
        data.cafe_members[target_idx].role = next_role.clone();
        let updated = data.cafe_members[target_idx].clone();
        push_moderation_log(
            data,
            ModLogInput {
                cafe_id: &cafe_id,
                actor_id: Some(&actor_id),
                action: "member-role-updated",
                target_user_id: Some(target_user_id),
                target_post_id: None,
                metadata: json!({ "previousRole": target_role, "nextRole": next_role }),
            },
            now_ms,
        );
        let profiles = state.domain_profiles([target_user_id], false)?;
        Ok(project_member(&updated, &profiles))
    })?;
    Ok(no_store_json(200, &out))
}

pub(super) fn handle_transfer_ownership(
    state: &CoreState,
    ledger: &Mutex<CommunityLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    slug: &str,
) -> Result<HttpResponse, ApiError> {
    let actor_id = require_user_401(ctx)?;
    let body_map = parse_body_object_lenient(req);
    let target_user_id = value_as_string(body_map.get("userId")).trim().to_string();
    if target_user_id.is_empty() {
        return Err(ApiError::bad_request("소유권을 받을 회원이 필요해요."));
    }
    let now_ms = unix_timestamp_ms();

    let out = run_ledger(state, ledger, false, |data| {
        let cafe = require_cafe(data, slug)?;
        let cafe_id = cafe.id.clone();
        let cafe_slug = cafe.slug.clone();
        let actor_role = effective_viewer_role(data, &cafe_id, Some(&actor_id), now_ms);
        if actor_role.as_deref() != Some("owner") {
            return Err(ApiError::forbidden("소유자만 소유권을 이전할 수 있어요."));
        }
        if target_user_id == actor_id {
            return Err(conflict_msg("이미 커뮤니티 소유자예요."));
        }
        let has_target = data
            .cafe_members
            .iter()
            .any(|m| m.cafe_id == cafe_id && m.user_id == target_user_id);
        if !has_target {
            return Err(ApiError::not_found("소유권을 받을 회원을 찾을 수 없어요."));
        }
        for member in data.cafe_members.iter_mut().filter(|m| m.cafe_id == cafe_id) {
            if member.user_id == target_user_id {
                member.role = "owner".to_string();
            } else if member.user_id == actor_id {
                member.role = "admin".to_string();
            }
        }
        if let Some(c) = data.cafes.iter_mut().find(|c| c.id == cafe_id) {
            c.created_by = target_user_id.clone();
            c.updated_at_ms = now_ms;
        }
        push_moderation_log(
            data,
            ModLogInput {
                cafe_id: &cafe_id,
                actor_id: Some(&actor_id),
                action: "ownership-transferred",
                target_user_id: Some(&target_user_id),
                target_post_id: None,
                metadata: json!({ "previousOwnerId": actor_id }),
            },
            now_ms,
        );
        let refreshed = require_cafe(data, &cafe_slug)?;
        let profiles = state.domain_profiles([refreshed.created_by.as_str()], false)?;
        Ok(project_cafe(
            data,
            refreshed,
            Some(&actor_id),
            &profiles,
            now_ms,
        ))
    })?;
    Ok(no_store_json(201, &out))
}

pub(super) fn handle_list_join_requests(
    state: &CoreState,
    ledger: &Mutex<CommunityLedger>,
    ctx: &RequestContext,
    slug: &str,
) -> Result<HttpResponse, ApiError> {
    let actor_id = require_user_401(ctx)?;
    let now_ms = unix_timestamp_ms();
    let out = run_ledger(state, ledger, true, |data| {
        let (cafe, _) = require_manage_role(data, slug, &actor_id, now_ms)?;
        let mut reqs: Vec<&CommunityCafeJoinRequestRecord> = data
            .cafe_join_requests
            .iter()
            .filter(|r| r.cafe_id == cafe.id && r.status == "pending")
            .collect();
        reqs.sort_by_key(|r| r.created_at_ms);
        reqs.truncate(200);
        let ids: Vec<&str> = reqs.iter().map(|r| r.user_id.as_str()).collect();
        let profiles = state.domain_profiles(ids, false)?;
        let items: Vec<Value> = reqs
            .into_iter()
            .map(|r| project_join_request(r, &profiles))
            .collect();
        Ok(Value::Array(items))
    })?;
    Ok(no_store_json(200, &out))
}

pub(super) fn handle_review_join_request(
    state: &CoreState,
    ledger: &Mutex<CommunityLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    slug: &str,
    request_id: &str,
) -> Result<HttpResponse, ApiError> {
    let actor_id = require_user_401(ctx)?;
    let body_map = parse_body_object_lenient(req);
    let decision = body_map.get("decision").and_then(Value::as_str).unwrap_or("");
    if !matches!(decision, "approve" | "reject") {
        return Err(ApiError::bad_request("승인 또는 거절을 선택해 주세요."));
    }
    let now_ms = unix_timestamp_ms();

    let out = run_ledger(state, ledger, false, |data| {
        let (cafe, _) = require_manage_role(data, slug, &actor_id, now_ms)?;
        let cafe_id = cafe.id.clone();
        let idx = data
            .cafe_join_requests
            .iter()
            .position(|r| r.id == request_id && r.cafe_id == cafe_id)
            .ok_or_else(|| ApiError::not_found("가입 요청을 찾을 수 없어요."))?;
        if data.cafe_join_requests[idx].status != "pending" {
            return Err(conflict_msg("이미 처리된 가입 요청이에요."));
        }
        let target_uid = data.cafe_join_requests[idx].user_id.clone();
        if decision == "approve" && is_actively_banned(data, &cafe_id, &target_uid, now_ms) {
            return Err(conflict_msg(
                "차단된 회원의 가입 요청은 승인할 수 없어요.",
            ));
        }
        if decision == "approve"
            && !data
                .cafe_members
                .iter()
                .any(|m| m.cafe_id == cafe_id && m.user_id == target_uid)
        {
            data.cafe_members.push(CommunityCafeMemberRecord {
                cafe_id: cafe_id.clone(),
                user_id: target_uid.clone(),
                role: "member".to_string(),
                joined_at_ms: now_ms,
            });
        }
        let jr = &mut data.cafe_join_requests[idx];
        jr.status = if decision == "approve" {
            "approved".to_string()
        } else {
            "rejected".to_string()
        };
        jr.reviewed_by = Some(actor_id.clone());
        jr.reviewed_at_ms = Some(now_ms);
        jr.updated_at_ms = now_ms;
        let updated = jr.clone();
        push_moderation_log(
            data,
            ModLogInput {
                cafe_id: &cafe_id,
                actor_id: Some(&actor_id),
                action: if decision == "approve" {
                    "join-request-approved"
                } else {
                    "join-request-rejected"
                },
                target_user_id: Some(&target_uid),
                target_post_id: None,
                metadata: json!({ "requestId": request_id }),
            },
            now_ms,
        );
        let profiles = state.domain_profiles([target_uid.as_str()], false)?;
        Ok(project_join_request(&updated, &profiles))
    })?;
    Ok(no_store_json(200, &out))
}

pub(super) fn handle_join_cafe(
    state: &CoreState,
    ledger: &Mutex<CommunityLedger>,
    runtime: &CommunityAttachmentRuntime,
    req: &HttpRequest,
    ctx: &RequestContext,
    peer: Option<IpAddr>,
    slug: &str,
) -> Result<HttpResponse, ApiError> {
    let user_id = require_user_401(ctx)?;
    enforce_community_rate_limit(
        runtime,
        state,
        req,
        peer,
        &user_id,
        RateLimitRule {
            bucket: "cafe-join",
            limit: CAFE_JOIN_LIMIT,
            window_ms: CAFE_JOIN_WINDOW_MS,
        },
    )?;
    let body_map = parse_body_object_lenient(req);
    let invite_code = clean_inline(&value_as_string(body_map.get("inviteCode")), 200);
    let message = clean_multiline(&value_as_string(body_map.get("message")), MAX_JOIN_MESSAGE);
    let now_ms = unix_timestamp_ms();

    let out = run_ledger(state, ledger, false, |data| {
        let cafe = require_cafe(data, slug)?;
        let cafe_id = cafe.id.clone();
        let cafe_slug = cafe.slug.clone();
        let join_policy = cafe.join_policy.clone();
        if cafe.status != "active" {
            return Err(ApiError::forbidden("보관된 커뮤니티에는 가입할 수 없어요."));
        }
        let st = viewer_state_for_cafe(data, &cafe_id, Some(&user_id), now_ms);
        if st.banned {
            return Err(ApiError::forbidden("이 커뮤니티에 가입할 수 없어요."));
        }
        if st.role.is_some() {
            let profiles = state.domain_profiles([cafe.created_by.as_str()], false)?;
            return Ok(project_cafe(data, cafe, Some(&user_id), &profiles, now_ms));
        }

        if !invite_code.is_empty() {
            let code_hash = sha256_hex(invite_code.as_bytes());
            let invite_idx = data
                .cafe_invites
                .iter()
                .position(|inv| {
                    inv.cafe_id == cafe_id
                        && inv.revoked_at_ms.is_none()
                        && inv.expires_at_ms > now_ms
                        && inv.use_count < inv.max_uses
                        && constant_time_eq(inv.code_hash.as_bytes(), code_hash.as_bytes())
                })
                .ok_or_else(|| conflict_msg("초대 코드가 유효하지 않거나 만료됐어요."))?;
            let invite_id = data.cafe_invites[invite_idx].id.clone();
            data.cafe_invites[invite_idx].use_count += 1;
            data.cafe_members.push(CommunityCafeMemberRecord {
                cafe_id: cafe_id.clone(),
                user_id: user_id.clone(),
                role: "member".to_string(),
                joined_at_ms: now_ms,
            });
            for jr in data
                .cafe_join_requests
                .iter_mut()
                .filter(|r| r.cafe_id == cafe_id && r.user_id == user_id && r.status == "pending")
            {
                jr.status = "cancelled".to_string();
                jr.updated_at_ms = now_ms;
            }
            push_moderation_log(
                data,
                ModLogInput {
                    cafe_id: &cafe_id,
                    actor_id: Some(&user_id),
                    action: "member-joined-by-invite",
                    target_user_id: Some(&user_id),
                    target_post_id: None,
                    metadata: json!({ "inviteId": invite_id }),
                },
                now_ms,
            );
        } else if join_policy == "invite" {
            return Err(ApiError::forbidden("초대 코드가 있어야 가입할 수 있어요."));
        } else if join_policy == "approval" {
            if let Some(existing) = data
                .cafe_join_requests
                .iter_mut()
                .find(|r| r.cafe_id == cafe_id && r.user_id == user_id)
            {
                existing.message = message;
                existing.status = "pending".to_string();
                existing.reviewed_by = None;
                existing.reviewed_at_ms = None;
                existing.updated_at_ms = now_ms;
            } else {
                data.cafe_join_requests.push(CommunityCafeJoinRequestRecord {
                    id: random_uuid_v4(),
                    cafe_id: cafe_id.clone(),
                    user_id: user_id.clone(),
                    message,
                    status: "pending".to_string(),
                    reviewed_by: None,
                    reviewed_at_ms: None,
                    created_at_ms: now_ms,
                    updated_at_ms: now_ms,
                });
            }
        } else {
            data.cafe_members.push(CommunityCafeMemberRecord {
                cafe_id: cafe_id.clone(),
                user_id: user_id.clone(),
                role: "member".to_string(),
                joined_at_ms: now_ms,
            });
            for jr in data
                .cafe_join_requests
                .iter_mut()
                .filter(|r| r.cafe_id == cafe_id && r.user_id == user_id && r.status == "pending")
            {
                jr.status = "cancelled".to_string();
                jr.updated_at_ms = now_ms;
            }
            push_moderation_log(
                data,
                ModLogInput {
                    cafe_id: &cafe_id,
                    actor_id: Some(&user_id),
                    action: "member-joined",
                    target_user_id: Some(&user_id),
                    target_post_id: None,
                    metadata: crate::http_types::json_empty_object(),
                },
                now_ms,
            );
        }

        let refreshed = require_cafe(data, &cafe_slug)?;
        let profiles = state.domain_profiles([refreshed.created_by.as_str()], false)?;
        Ok(project_cafe(
            data,
            refreshed,
            Some(&user_id),
            &profiles,
            now_ms,
        ))
    })?;
    Ok(no_store_json(201, &out))
}

pub(super) fn handle_leave_cafe(
    state: &CoreState,
    ledger: &Mutex<CommunityLedger>,
    ctx: &RequestContext,
    slug: &str,
) -> Result<HttpResponse, ApiError> {
    let user_id = require_user_401(ctx)?;
    let now_ms = unix_timestamp_ms();
    let out = run_ledger(state, ledger, false, |data| {
        let cafe = require_cafe(data, slug)?;
        let cafe_id = cafe.id.clone();
        let cafe_slug = cafe.slug.clone();
        let st = viewer_state_for_cafe(data, &cafe_id, Some(&user_id), now_ms);
        let eff_role = if st.banned { None } else { st.role };
        if eff_role.as_deref() == Some("owner") {
            return Err(conflict_msg(
                "소유권을 다른 회원에게 이전한 뒤 탈퇴할 수 있어요.",
            ));
        }
        if eff_role.is_none() {
            if let Some(req_id) = st.pending_request_id {
                if let Some(jr) = data
                    .cafe_join_requests
                    .iter_mut()
                    .find(|r| r.id == req_id && r.user_id == user_id && r.status == "pending")
                {
                    jr.status = "cancelled".to_string();
                    jr.updated_at_ms = now_ms;
                }
            }
        } else {
            data.cafe_members
                .retain(|m| !(m.cafe_id == cafe_id && m.user_id == user_id));
            push_moderation_log(
                data,
                ModLogInput {
                    cafe_id: &cafe_id,
                    actor_id: Some(&user_id),
                    action: "member-left",
                    target_user_id: Some(&user_id),
                    target_post_id: None,
                    metadata: crate::http_types::json_empty_object(),
                },
                now_ms,
            );
        }
        let refreshed = require_cafe(data, &cafe_slug)?;
        let profiles = state.domain_profiles([refreshed.created_by.as_str()], false)?;
        Ok(project_cafe(
            data,
            refreshed,
            Some(&user_id),
            &profiles,
            now_ms,
        ))
    })?;
    Ok(no_store_json(200, &out))
}
