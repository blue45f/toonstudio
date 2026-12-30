#![forbid(unsafe_code)]
//! 카페 초대 코드·차단·모더레이션 로그 핸들러(7개 라우트).

use std::net::IpAddr;
use std::sync::Mutex;

use serde_json::{json, Value};

use super::cafe_access::{
    push_moderation_log, require_manage_role, require_moderate_role, ModLogInput,
};
use super::types::{
    role_rank, CommunityAttachmentRuntime, CommunityCafeBanRecord, CommunityCafeInviteRecord,
    CommunityLedger, MAX_BAN_REASON,
};
use super::{
    clean_inline, clean_multiline, conflict_msg, enforce_community_rate_limit, no_store_json,
    parse_body_object_lenient, parse_limit_default, require_user_401, value_as_string,
    RateLimitRule,
};
use crate::crypto::{
    base64url_encode, format_iso8601_utc, parse_iso8601_ms, random_bytes, random_uuid_v4,
    sha256_hex, unix_timestamp_ms,
};
use crate::http_types::{percent_encode_component, HttpRequest, HttpResponse};
use crate::routes::domain_store::run_ledger;
use crate::routes::domain_users::Profiles;
use crate::routes::CoreState;
use crate::security_middleware::{ApiError, RequestContext};

const DAY_MS: u64 = 24 * 60 * 60_000;
const MAX_BAN_DURATION_MS: u64 = 366 * DAY_MS;
const CAFE_INVITE_LIMIT: usize = 20;
const CAFE_INVITE_WINDOW_MS: u64 = 60 * 60_000;

fn project_invite(inv: &CommunityCafeInviteRecord, profiles: &Profiles) -> Value {
    let creator_name = inv
        .created_by
        .as_deref()
        .map(|uid| {
            profiles
                .get(uid)
                .and_then(|p| p.name.as_deref())
                .unwrap_or("알 수 없음")
        })
        .unwrap_or("탈퇴한 운영진");
    json!({
        "id": inv.id,
        "createdBy": inv.created_by,
        "creatorName": creator_name,
        "maxUses": inv.max_uses,
        "useCount": inv.use_count,
        "expiresAt": format_iso8601_utc(inv.expires_at_ms),
        "revokedAt": inv.revoked_at_ms.map(format_iso8601_utc),
        "createdAt": format_iso8601_utc(inv.created_at_ms),
    })
}

fn project_ban(b: &CommunityCafeBanRecord, profiles: &Profiles) -> Value {
    let user_prof = profiles.get(&b.user_id);
    let actor_name = b
        .banned_by
        .as_deref()
        .map(|uid| {
            profiles
                .get(uid)
                .and_then(|p| p.name.as_deref())
                .unwrap_or("알 수 없음")
        })
        .unwrap_or("탈퇴한 운영진");
    json!({
        "userId": b.user_id,
        "userName": user_prof.and_then(|p| p.name.as_deref()).unwrap_or("알 수 없음"),
        "userAvatar": user_prof.and_then(|p| p.avatar.as_deref()),
        "reason": b.reason,
        "bannedBy": b.banned_by,
        "bannedByName": actor_name,
        "expiresAt": b.expires_at_ms.map(format_iso8601_utc),
        "createdAt": format_iso8601_utc(b.created_at_ms),
    })
}

fn parse_positive_f64(val: Option<&Value>) -> Option<f64> {
    match val? {
        Value::Number(n) => n.as_f64().filter(|f| f.is_finite() && *f > 0.0),
        Value::String(s) => s
            .trim()
            .parse::<f64>()
            .ok()
            .filter(|f| f.is_finite() && *f > 0.0),
        _ => None,
    }
}

pub(super) fn handle_list_invites(
    state: &CoreState,
    ledger: &Mutex<CommunityLedger>,
    ctx: &RequestContext,
    slug: &str,
) -> Result<HttpResponse, ApiError> {
    let actor_id = require_user_401(ctx)?;
    let now_ms = unix_timestamp_ms();
    let out = run_ledger(state, ledger, true, |data| {
        let (cafe, _) = require_manage_role(data, slug, &actor_id, now_ms)?;
        let mut invites: Vec<&CommunityCafeInviteRecord> = data
            .cafe_invites
            .iter()
            .filter(|inv| inv.cafe_id == cafe.id)
            .collect();
        invites.sort_by_key(|a| std::cmp::Reverse(a.created_at_ms));
        invites.truncate(200);
        let ids: Vec<&str> = invites
            .iter()
            .filter_map(|inv| inv.created_by.as_deref())
            .collect();
        let profiles = state.domain_profiles(ids, false)?;
        let items: Vec<Value> = invites
            .into_iter()
            .map(|inv| project_invite(inv, &profiles))
            .collect();
        Ok(Value::Array(items))
    })?;
    Ok(no_store_json(200, &out))
}

pub(super) fn handle_create_invite(
    state: &CoreState,
    ledger: &Mutex<CommunityLedger>,
    runtime: &CommunityAttachmentRuntime,
    req: &HttpRequest,
    ctx: &RequestContext,
    peer: Option<IpAddr>,
    slug: &str,
) -> Result<HttpResponse, ApiError> {
    let actor_id = require_user_401(ctx)?;
    enforce_community_rate_limit(
        runtime,
        state,
        req,
        peer,
        &actor_id,
        RateLimitRule {
            bucket: "cafe-invite",
            limit: CAFE_INVITE_LIMIT,
            window_ms: CAFE_INVITE_WINDOW_MS,
        },
    )?;
    let body_map = parse_body_object_lenient(req);
    let max_uses = parse_positive_f64(body_map.get("maxUses"))
        .map_or(1_u32, |v| (v.floor() as u32).clamp(1, 100));
    let expires_days = parse_positive_f64(body_map.get("expiresInDays"))
        .map_or(7.0_f64, |v| v.clamp(1.0, 30.0));
    let now_ms = unix_timestamp_ms();
    let expires_at_ms = now_ms.saturating_add((expires_days * (DAY_MS as f64)) as u64);

    let out = run_ledger(state, ledger, false, |data| {
        let (cafe, _) = require_manage_role(data, slug, &actor_id, now_ms)?;
        if cafe.status != "active" {
            return Err(ApiError::forbidden(
                "보관된 커뮤니티에서는 초대를 만들 수 없어요.",
            ));
        }
        let cafe_id = cafe.id.clone();
        let cafe_slug = cafe.slug.clone();
        let raw_bytes = random_bytes(24).map_err(|_| {
            ApiError::error_message(500, "초대 코드를 생성하지 못했어요.")
        })?;
        let code = base64url_encode(&raw_bytes);
        let code_hash = sha256_hex(code.as_bytes());
        let id = random_uuid_v4();
        data.cafe_invites.push(CommunityCafeInviteRecord {
            id: id.clone(),
            cafe_id: cafe_id.clone(),
            code_hash,
            created_by: Some(actor_id.clone()),
            max_uses,
            use_count: 0,
            expires_at_ms,
            revoked_at_ms: None,
            created_at_ms: now_ms,
        });
        push_moderation_log(
            data,
            ModLogInput {
                cafe_id: &cafe_id,
                actor_id: Some(&actor_id),
                action: "invite-created",
                target_user_id: None,
                target_post_id: None,
                metadata: json!({
                    "inviteId": id,
                    "maxUses": max_uses,
                    "expiresAt": format_iso8601_utc(expires_at_ms),
                }),
            },
            now_ms,
        );
        let profiles = state.domain_profiles([actor_id.as_str()], false)?;
        let creator_name = profiles
            .get(&actor_id)
            .and_then(|p| p.name.as_deref())
            .unwrap_or("알 수 없음");
        let share_path = format!(
            "/community/cafes/{}?invite={}",
            percent_encode_component(&cafe_slug),
            percent_encode_component(&code),
        );
        Ok(json!({
            "id": id,
            "createdBy": actor_id,
            "creatorName": creator_name,
            "maxUses": max_uses,
            "useCount": 0,
            "expiresAt": format_iso8601_utc(expires_at_ms),
            "revokedAt": Value::Null,
            "createdAt": format_iso8601_utc(now_ms),
            "code": code,
            "sharePath": share_path,
        }))
    })?;
    Ok(no_store_json(201, &out))
}

pub(super) fn handle_revoke_invite(
    state: &CoreState,
    ledger: &Mutex<CommunityLedger>,
    ctx: &RequestContext,
    slug: &str,
    invite_id: &str,
) -> Result<HttpResponse, ApiError> {
    let actor_id = require_user_401(ctx)?;
    let now_ms = unix_timestamp_ms();
    let out = run_ledger(state, ledger, false, |data| {
        let (cafe, _) = require_manage_role(data, slug, &actor_id, now_ms)?;
        let cafe_id = cafe.id.clone();
        let mut revoked = false;
        if let Some(inv) = data
            .cafe_invites
            .iter_mut()
            .find(|i| i.id == invite_id && i.cafe_id == cafe_id && i.revoked_at_ms.is_none())
        {
            inv.revoked_at_ms = Some(now_ms);
            revoked = true;
        }
        if revoked {
            push_moderation_log(
                data,
                ModLogInput {
                    cafe_id: &cafe_id,
                    actor_id: Some(&actor_id),
                    action: "invite-revoked",
                    target_user_id: None,
                    target_post_id: None,
                    metadata: json!({ "inviteId": invite_id }),
                },
                now_ms,
            );
        }
        Ok(json!({ "revoked": revoked }))
    })?;
    Ok(no_store_json(200, &out))
}

pub(super) fn handle_list_bans(
    state: &CoreState,
    ledger: &Mutex<CommunityLedger>,
    ctx: &RequestContext,
    slug: &str,
) -> Result<HttpResponse, ApiError> {
    let actor_id = require_user_401(ctx)?;
    let now_ms = unix_timestamp_ms();
    let out = run_ledger(state, ledger, true, |data| {
        let (cafe, _) = require_moderate_role(data, slug, &actor_id, now_ms)?;
        let mut bans: Vec<&CommunityCafeBanRecord> = data
            .cafe_bans
            .iter()
            .filter(|b| b.cafe_id == cafe.id && b.expires_at_ms.is_none_or(|e| e > now_ms))
            .collect();
        bans.sort_by_key(|a| std::cmp::Reverse(a.created_at_ms));
        bans.truncate(500);
        let mut ids: Vec<&str> = Vec::with_capacity(bans.len() * 2);
        for b in &bans {
            ids.push(&b.user_id);
            if let Some(ref actor) = b.banned_by {
                ids.push(actor);
            }
        }
        let profiles = state.domain_profiles(ids, false)?;
        let items: Vec<Value> = bans
            .into_iter()
            .map(|b| project_ban(b, &profiles))
            .collect();
        Ok(Value::Array(items))
    })?;
    Ok(no_store_json(200, &out))
}

fn parse_ban_expiry(raw: Option<&Value>, now_ms: u64) -> Result<Option<u64>, ApiError> {
    let cleaned = clean_inline(&value_as_string(raw), 80);
    if cleaned.is_empty() {
        return Ok(None);
    }
    let parsed = parse_iso8601_ms(&cleaned)
        .and_then(|v| u64::try_from(v).ok())
        .filter(|&ms| ms > now_ms)
        .ok_or_else(|| ApiError::bad_request("차단 만료 시각은 현재 이후여야 해요."))?;
    if parsed > now_ms.saturating_add(MAX_BAN_DURATION_MS) {
        return Err(ApiError::bad_request(
            "차단 기간은 최대 1년까지 설정할 수 있어요.",
        ));
    }
    Ok(Some(parsed))
}

pub(super) fn handle_ban_member(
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
        return Err(ApiError::bad_request("차단할 회원이 필요해요."));
    }
    let now_ms = unix_timestamp_ms();

    let out = run_ledger(state, ledger, false, |data| {
        let (cafe, actor_role) = require_moderate_role(data, slug, &actor_id, now_ms)?;
        let cafe_id = cafe.id.clone();
        if target_user_id == actor_id {
            return Err(conflict_msg("자신을 차단할 수 없어요."));
        }
        let profiles = state.domain_profiles([target_user_id.as_str(), actor_id.as_str()], false)?;
        if profiles.get(&target_user_id).is_none() {
            return Err(ApiError::not_found("사용자를 찾을 수 없어요."));
        }
        let target_role = data
            .cafe_members
            .iter()
            .find(|m| m.cafe_id == cafe_id && m.user_id == target_user_id)
            .map(|m| m.role.clone());
        if target_role.as_deref() == Some("owner") {
            return Err(ApiError::forbidden("커뮤니티 소유자는 차단할 수 없어요."));
        }
        if let Some(ref tr) = target_role {
            if role_rank(Some(&actor_role)) <= role_rank(Some(tr)) {
                return Err(ApiError::forbidden(
                    "자신과 같거나 높은 역할의 회원은 차단할 수 없어요.",
                ));
            }
        }
        let reason = clean_multiline(&value_as_string(body_map.get("reason")), MAX_BAN_REASON);
        if reason.chars().count() < 2 {
            return Err(ApiError::bad_request("차단 사유를 2자 이상 입력해 주세요."));
        }
        let expires_at_ms = parse_ban_expiry(body_map.get("expiresAt"), now_ms)?;
        let record = CommunityCafeBanRecord {
            cafe_id: cafe_id.clone(),
            user_id: target_user_id.clone(),
            reason: reason.clone(),
            banned_by: Some(actor_id.clone()),
            expires_at_ms,
            created_at_ms: now_ms,
        };
        if let Some(existing) = data
            .cafe_bans
            .iter_mut()
            .find(|b| b.cafe_id == cafe_id && b.user_id == target_user_id)
        {
            *existing = record.clone();
        } else {
            data.cafe_bans.push(record.clone());
        }
        data.cafe_members
            .retain(|m| !(m.cafe_id == cafe_id && m.user_id == target_user_id));
        for jr in data
            .cafe_join_requests
            .iter_mut()
            .filter(|r| r.cafe_id == cafe_id && r.user_id == target_user_id && r.status == "pending")
        {
            jr.status = "rejected".to_string();
            jr.reviewed_by = Some(actor_id.clone());
            jr.reviewed_at_ms = Some(now_ms);
            jr.updated_at_ms = now_ms;
        }
        push_moderation_log(
            data,
            ModLogInput {
                cafe_id: &cafe_id,
                actor_id: Some(&actor_id),
                action: "member-banned",
                target_user_id: Some(&target_user_id),
                target_post_id: None,
                metadata: json!({
                    "reason": reason,
                    "expiresAt": expires_at_ms.map(format_iso8601_utc),
                }),
            },
            now_ms,
        );
        Ok(project_ban(&record, &profiles))
    })?;
    Ok(no_store_json(201, &out))
}

pub(super) fn handle_unban_member(
    state: &CoreState,
    ledger: &Mutex<CommunityLedger>,
    ctx: &RequestContext,
    slug: &str,
    banned_user_id: &str,
) -> Result<HttpResponse, ApiError> {
    let actor_id = require_user_401(ctx)?;
    let now_ms = unix_timestamp_ms();
    let out = run_ledger(state, ledger, false, |data| {
        let (cafe, _) = require_moderate_role(data, slug, &actor_id, now_ms)?;
        let cafe_id = cafe.id.clone();
        let before = data.cafe_bans.len();
        data.cafe_bans
            .retain(|b| !(b.cafe_id == cafe_id && b.user_id == banned_user_id));
        let removed = data.cafe_bans.len() < before;
        if removed {
            push_moderation_log(
                data,
                ModLogInput {
                    cafe_id: &cafe_id,
                    actor_id: Some(&actor_id),
                    action: "member-unbanned",
                    target_user_id: Some(banned_user_id),
                    target_post_id: None,
                    metadata: crate::http_types::json_empty_object(),
                },
                now_ms,
            );
        }
        Ok(json!({ "removed": removed }))
    })?;
    Ok(no_store_json(200, &out))
}

pub(super) fn handle_list_moderation_logs(
    state: &CoreState,
    ledger: &Mutex<CommunityLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    slug: &str,
) -> Result<HttpResponse, ApiError> {
    let actor_id = require_user_401(ctx)?;
    let limit = parse_limit_default(req.query_first("limit"), 20);
    let now_ms = unix_timestamp_ms();
    let out = run_ledger(state, ledger, true, |data| {
        let (cafe, _) = require_moderate_role(data, slug, &actor_id, now_ms)?;
        let mut logs: Vec<_> = data
            .cafe_moderation_logs
            .iter()
            .filter(|l| l.cafe_id == cafe.id)
            .collect();
        logs.sort_by_key(|a| std::cmp::Reverse(a.created_at_ms));
        logs.truncate(limit);
        let ids: Vec<&str> = logs
            .iter()
            .filter_map(|l| l.actor_id.as_deref())
            .collect();
        let profiles = state.domain_profiles(ids, false)?;
        let items: Vec<Value> = logs
            .into_iter()
            .map(|l| {
                let actor_name = l
                    .actor_id
                    .as_deref()
                    .map(|uid| {
                        profiles
                            .get(uid)
                            .and_then(|p| p.name.as_deref())
                            .unwrap_or("알 수 없음")
                    })
                    .unwrap_or("탈퇴한 운영진");
                json!({
                    "id": l.id,
                    "actorId": l.actor_id,
                    "actorName": actor_name,
                    "action": l.action,
                    "targetUserId": l.target_user_id,
                    "targetPostId": l.target_post_id,
                    "metadata": if l.metadata.is_object() { l.metadata.clone() } else { crate::http_types::json_empty_object() },
                    "createdAt": format_iso8601_utc(l.created_at_ms),
                })
            })
            .collect();
        Ok(Value::Array(items))
    })?;
    Ok(no_store_json(200, &out))
}
