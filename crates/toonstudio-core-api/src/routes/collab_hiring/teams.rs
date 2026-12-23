#![forbid(unsafe_code)]
//! 창작자 협업 팀·초대·그룹(`/api/collaborations/teams*`) 12개 엔드포인트 구현.

use std::sync::Mutex;

use serde_json::{json, Value};

use crate::crypto::{format_iso8601_utc, random_uuid_v4, unix_timestamp_ms};
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::routes::domain_store::run_ledger;
use crate::routes::CoreState;
use crate::security_middleware::{ApiError, RequestContext};

use super::model::{
    bad_input, check_account_id, check_hiring_uuid, check_revision, check_strict_keys,
    check_trimmed_text, check_unique_strings, display_name_of, is_blocked_between, member_key,
    parse_json_obj, require_active_account, require_active_user, HiringWorkspace, TeamGroupRecord,
    TeamMemberRecord, TeamRecord, INVITE_TTL_MS,
};

fn too_many(msg: &str) -> ApiError {
    ApiError::new(
        429,
        json!({ "statusCode": 429, "error": "Too Many Requests", "message": msg }),
    )
}

pub fn require_team<'a>(
    ws: &'a HiringWorkspace,
    actor: &str,
    team_id: &str,
    owner_only: bool,
) -> Result<&'a TeamRecord, ApiError> {
    let Some(team) = ws.teams.get(team_id) else {
        return Err(ApiError::not_found("참여 중인 팀을 찾을 수 없어요."));
    };
    let active_member = ws
        .team_members
        .get(&member_key(team_id, actor))
        .is_some_and(|m| m.status == "active");
    if !active_member {
        return Err(ApiError::not_found("참여 중인 팀을 찾을 수 없어요."));
    }
    if owner_only && team.owner_id != actor {
        return Err(ApiError::forbidden("팀 소유자만 관리할 수 있어요."));
    }
    Ok(team)
}

pub fn handle_teams(
    state: &CoreState,
    ledger: &Mutex<HiringWorkspace>,
    req: &HttpRequest,
    ctx: &RequestContext,
    segs: &[&str],
) -> Result<Option<HttpResponse>, ApiError> {
    use HttpMethod::*;
    match (&req.method, segs) {
        (Get | Head, []) => {
            let actor = require_active_user(state, ctx)?;
            let out = run_ledger(state, ledger, true, |ws| {
                let mut rows: Vec<&TeamRecord> = ws
                    .teams
                    .values()
                    .filter(|t| {
                        ws.team_members
                            .get(&member_key(&t.id, &actor))
                            .is_some_and(|m| m.status == "active")
                    })
                    .collect();
                rows.sort_by_key(|a| std::cmp::Reverse(a.created_at_ms));
                rows.truncate(100);
                let items: Vec<Value> = rows
                    .into_iter()
                    .map(|t| {
                        let count = ws
                            .team_members
                            .values()
                            .filter(|m| m.team_id == t.id && m.status == "active")
                            .count();
                        json!({
                            "id": t.id,
                            "name": t.name,
                            "ownerId": t.owner_id,
                            "revision": t.revision,
                            "myRole": if t.owner_id == actor { "owner" } else { "member" },
                            "memberCount": count,
                        })
                    })
                    .collect();
                Ok(Value::Array(items))
            })?;
            Ok(Some(HttpResponse::json(200, &out)))
        }
        (Post, []) => {
            let actor = require_active_user(state, ctx)?;
            let obj = parse_json_obj(&req.body)?;
            check_strict_keys(&obj, &["name"])?;
            let name = check_trimmed_text(obj.get("name"), 1, 100)?;
            let now = unix_timestamp_ms();
            let out = run_ledger(state, ledger, false, |ws| {
                let owned = ws.teams.values().filter(|t| t.owner_id == actor).count();
                if owned >= 20 {
                    return Err(too_many("직접 만든 팀은 최대 20개까지 보관할 수 있어요."));
                }
                let id = random_uuid_v4();
                ws.teams.insert(
                    id.clone(),
                    TeamRecord {
                        id: id.clone(),
                        name,
                        owner_id: actor.clone(),
                        revision: 1,
                        created_at_ms: now,
                    },
                );
                ws.team_members.insert(
                    member_key(&id, &actor),
                    TeamMemberRecord {
                        team_id: id.clone(),
                        user_id: actor.clone(),
                        status: "active".into(),
                        invite_expires_at_ms: None,
                        invite_revision: 1,
                    },
                );
                Ok(json!({ "id": id }))
            })?;
            Ok(Some(HttpResponse::json(201, &out)))
        }
        (Get | Head, [seg]) if seg.eq_ignore_ascii_case("invitations") => {
            let actor = require_active_user(state, ctx)?;
            let now = unix_timestamp_ms();
            let out = run_ledger(state, ledger, true, |ws| {
                let mut pending: Vec<(&TeamMemberRecord, &TeamRecord)> = ws
                    .team_members
                    .values()
                    .filter(|m| {
                        m.user_id == actor
                            && m.status == "invited"
                            && m.invite_expires_at_ms.is_some_and(|exp| exp > now)
                    })
                    .filter_map(|m| ws.teams.get(&m.team_id).map(|t| (m, t)))
                    .collect();
                let owner_ids: Vec<&str> = pending.iter().map(|(_, t)| t.owner_id.as_str()).collect();
                let profiles = state.domain_profiles(owner_ids, false)?;
                pending.sort_by_key(|(m, _)| m.invite_expires_at_ms.unwrap_or(u64::MAX));
                let mut items = Vec::new();
                for (m, t) in pending {
                    if !profiles.get(&t.owner_id).is_some_and(|p| p.active) {
                        continue;
                    }
                    if is_blocked_between(state, ws, &actor, &t.owner_id)? {
                        continue;
                    }
                    items.push(json!({
                        "teamId": m.team_id,
                        "teamName": t.name,
                        "expiresAt": format_iso8601_utc(m.invite_expires_at_ms.unwrap_or(now)),
                        "revision": m.invite_revision,
                    }));
                    if items.len() >= 100 {
                        break;
                    }
                }
                Ok(Value::Array(items))
            })?;
            Ok(Some(HttpResponse::json(200, &out)))
        }
        (Patch, [id]) => {
            let actor = require_active_user(state, ctx)?;
            let team_id = check_hiring_uuid(id)?;
            let obj = parse_json_obj(&req.body)?;
            check_strict_keys(&obj, &["name", "expectedRevision"])?;
            let name = check_trimmed_text(obj.get("name"), 1, 100)?;
            let expected = check_revision(obj.get("expectedRevision"), 0)?;
            let out = run_ledger(state, ledger, false, |ws| {
                let cur_rev = require_team(ws, &actor, &team_id, true)?.revision;
                if cur_rev != expected {
                    return Err(ApiError::conflict(
                        "team_conflict",
                        "팀 정보가 변경되었어요.",
                        None,
                    ));
                }
                if let Some(team) = ws.teams.get_mut(&team_id) {
                    team.name = name;
                    team.revision = team.revision.saturating_add(1);
                }
                Ok(json!({ "ok": true }))
            })?;
            Ok(Some(HttpResponse::json(200, &out)))
        }
        (Get | Head, [id, sub]) if sub.eq_ignore_ascii_case("members") => {
            let actor = require_active_user(state, ctx)?;
            let team_id = check_hiring_uuid(id)?;
            let out = run_ledger(state, ledger, true, |ws| {
                let owner_id = require_team(ws, &actor, &team_id, false)?.owner_id.clone();
                let mut rows: Vec<&TeamMemberRecord> = ws
                    .team_members
                    .values()
                    .filter(|m| m.team_id == team_id && m.status != "left")
                    .collect();
                rows.sort_by(|a, b| a.user_id.cmp(&b.user_id));
                rows.truncate(200);
                let profiles =
                    state.domain_profiles(rows.iter().map(|m| m.user_id.as_str()), false)?;
                let items: Vec<Value> = rows
                    .into_iter()
                    .map(|m| {
                        json!({
                            "userId": m.user_id,
                            "displayName": display_name_of(&profiles, &m.user_id),
                            "role": if m.user_id == owner_id { "owner" } else { "member" },
                            "status": m.status,
                            "inviteExpiresAt": m.invite_expires_at_ms.map(format_iso8601_utc),
                        })
                    })
                    .collect();
                Ok(Value::Array(items))
            })?;
            Ok(Some(HttpResponse::json(200, &out)))
        }
        (Post, [id, sub]) if sub.eq_ignore_ascii_case("invitations") => {
            let actor = require_active_user(state, ctx)?;
            let team_id = check_hiring_uuid(id)?;
            let obj = parse_json_obj(&req.body)?;
            check_strict_keys(&obj, &["targetAccountId"])?;
            let target = check_account_id(
                obj.get("targetAccountId").and_then(Value::as_str).unwrap_or(""),
                false,
            )?;
            let now = unix_timestamp_ms();
            let out = run_ledger(state, ledger, false, |ws| {
                require_team(ws, &actor, &team_id, true)?;
                require_active_account(state, &target)?;
                if actor == target {
                    return Err(ApiError::conflict(
                        "team_self_invite",
                        "자신을 초대할 수 없어요.",
                        None,
                    ));
                }
                if is_blocked_between(state, ws, &actor, &target)? {
                    return Err(ApiError::forbidden("이 계정을 초대할 수 없어요."));
                }
                let active_or_live = ws
                    .team_members
                    .values()
                    .filter(|m| {
                        m.team_id == team_id
                            && (m.status == "active"
                                || (m.status == "invited"
                                    && m.invite_expires_at_ms.is_some_and(|exp| exp > now)))
                    })
                    .count();
                if active_or_live >= 200 {
                    return Err(too_many("팀의 구성원·대기 초대는 최대 200명이에요."));
                }
                let key = member_key(&team_id, &target);
                let exp = now.saturating_add(INVITE_TTL_MS);
                if let Some(existing) = ws.team_members.get_mut(&key) {
                    let reinvitable = existing.status == "left"
                        || (existing.status == "invited"
                            && existing.invite_expires_at_ms.is_none_or(|e| e <= now));
                    if !reinvitable {
                        return Err(ApiError::conflict(
                            "team_invite_exists",
                            "이미 참여 중이거나 유효한 초대가 있어요.",
                            None,
                        ));
                    }
                    existing.status = "invited".into();
                    existing.invite_expires_at_ms = Some(exp);
                    existing.invite_revision = existing.invite_revision.saturating_add(1);
                } else {
                    ws.team_members.insert(
                        key,
                        TeamMemberRecord {
                            team_id: team_id.clone(),
                            user_id: target,
                            status: "invited".into(),
                            invite_expires_at_ms: Some(exp),
                            invite_revision: 1,
                        },
                    );
                }
                Ok(json!({ "ok": true }))
            })?;
            Ok(Some(HttpResponse::json(201, &out)))
        }
        (Post, [id, sub]) if sub.eq_ignore_ascii_case("respond") => {
            let actor = require_active_user(state, ctx)?;
            let team_id = check_hiring_uuid(id)?;
            let obj = parse_json_obj(&req.body)?;
            check_strict_keys(&obj, &["accept", "inviteRevision"])?;
            let accept = obj.get("accept").and_then(Value::as_bool).ok_or_else(bad_input)?;
            let rev = check_revision(obj.get("inviteRevision"), 0)?;
            let now = unix_timestamp_ms();
            let out = run_ledger(state, ledger, false, |ws| {
                let owner_id = ws
                    .teams
                    .get(&team_id)
                    .ok_or_else(|| ApiError::not_found("팀을 찾을 수 없어요."))?
                    .owner_id
                    .clone();
                require_active_account(state, &owner_id)?;
                if accept && is_blocked_between(state, ws, &actor, &owner_id)? {
                    return Err(ApiError::forbidden("이 초대를 수락할 수 없어요."));
                }
                let key = member_key(&team_id, &actor);
                let Some(mem) = ws.team_members.get_mut(&key) else {
                    return Err(ApiError::conflict(
                        "team_invite_missing",
                        "내 초대가 없거나 만료·변경되었어요.",
                        None,
                    ));
                };
                if mem.status != "invited"
                    || mem.invite_revision != rev
                    || mem.invite_expires_at_ms.is_none_or(|e| e <= now)
                {
                    return Err(ApiError::conflict(
                        "team_invite_missing",
                        "내 초대가 없거나 만료·변경되었어요.",
                        None,
                    ));
                }
                mem.status = if accept { "active" } else { "left" }.into();
                mem.invite_expires_at_ms = None;
                Ok(json!({ "ok": true, "documentAccessGranted": false }))
            })?;
            Ok(Some(HttpResponse::json(201, &out)))
        }
        (Delete, [id, sub, target_raw]) if sub.eq_ignore_ascii_case("members") => {
            let actor = require_active_user(state, ctx)?;
            let team_id = check_hiring_uuid(id)?;
            let target = check_account_id(target_raw, false)?;
            let now = unix_timestamp_ms();
            let out = run_ledger(state, ledger, false, |ws| {
                let owner_id = require_team(ws, &actor, &team_id, actor != target)?
                    .owner_id
                    .clone();
                if owner_id == target {
                    return Err(ApiError::conflict(
                        "team_owner_protected",
                        "마지막 팀 소유자는 탈퇴하거나 제거할 수 없어요.",
                        None,
                    ));
                }
                let key = member_key(&team_id, &target);
                let was_active = match ws.team_members.get_mut(&key) {
                    Some(mem) if mem.status != "left" => {
                        let prev_active = mem.status == "active";
                        mem.status = "left".into();
                        mem.invite_expires_at_ms = None;
                        mem.invite_revision = mem.invite_revision.saturating_add(1);
                        prev_active
                    }
                    _ => return Err(ApiError::not_found("팀 구성원을 찾을 수 없어요.")),
                };
                for grp in ws.team_groups.values_mut() {
                    if grp.team_id == team_id {
                        grp.member_ids.retain(|uid| uid != &target);
                    }
                }
                if was_active {
                    ws.revoke_member_rooms(&team_id, &target);
                }
                ws.redact_confirmations(
                    |c| c.team_id == team_id && (c.requester_id == target || c.target_id == target),
                    "relationship-ended",
                    now,
                );
                Ok(json!({ "ok": true }))
            })?;
            Ok(Some(HttpResponse::json(200, &out)))
        }
        (Get | Head, [id, sub]) if sub.eq_ignore_ascii_case("groups") => {
            let actor = require_active_user(state, ctx)?;
            let team_id = check_hiring_uuid(id)?;
            let out = run_ledger(state, ledger, true, |ws| {
                require_team(ws, &actor, &team_id, false)?;
                let mut rows: Vec<&TeamGroupRecord> = ws
                    .team_groups
                    .values()
                    .filter(|g| g.team_id == team_id)
                    .collect();
                rows.sort_by(|a, b| a.name.cmp(&b.name));
                rows.truncate(50);
                let items: Vec<Value> = rows
                    .into_iter()
                    .map(|g| {
                        let mut mids = g.member_ids.clone();
                        mids.sort();
                        json!({
                            "id": g.id,
                            "teamId": team_id,
                            "name": g.name,
                            "memberIds": mids,
                        })
                    })
                    .collect();
                Ok(Value::Array(items))
            })?;
            Ok(Some(HttpResponse::json(200, &out)))
        }
        (Post, [id, sub]) if sub.eq_ignore_ascii_case("groups") => {
            let actor = require_active_user(state, ctx)?;
            let team_id = check_hiring_uuid(id)?;
            let obj = parse_json_obj(&req.body)?;
            check_strict_keys(&obj, &["name", "memberIds"])?;
            let name = check_trimmed_text(obj.get("name"), 1, 80)?;
            let member_ids = check_unique_strings(obj.get("memberIds"), 0, 200, 128)?;
            let out = save_group(state, ledger, &actor, &team_id, None, name, member_ids)?;
            Ok(Some(HttpResponse::json(201, &out)))
        }
        (Patch, [id, sub, gid]) if sub.eq_ignore_ascii_case("groups") => {
            let actor = require_active_user(state, ctx)?;
            let team_id = check_hiring_uuid(id)?;
            let group_id = check_hiring_uuid(gid)?;
            let obj = parse_json_obj(&req.body)?;
            check_strict_keys(&obj, &["name", "memberIds"])?;
            let name = check_trimmed_text(obj.get("name"), 1, 80)?;
            let member_ids = check_unique_strings(obj.get("memberIds"), 0, 200, 128)?;
            let out = save_group(
                state,
                ledger,
                &actor,
                &team_id,
                Some(group_id),
                name,
                member_ids,
            )?;
            Ok(Some(HttpResponse::json(200, &out)))
        }
        (Delete, [id, sub, gid]) if sub.eq_ignore_ascii_case("groups") => {
            let actor = require_active_user(state, ctx)?;
            let team_id = check_hiring_uuid(id)?;
            let group_id = check_hiring_uuid(gid)?;
            let out = run_ledger(state, ledger, false, |ws| {
                require_team(ws, &actor, &team_id, true)?;
                let matched = ws
                    .team_groups
                    .get(&group_id)
                    .is_some_and(|g| g.team_id == team_id);
                if !matched {
                    return Err(ApiError::not_found("팀의 그룹을 찾을 수 없어요."));
                }
                ws.team_groups.remove(&group_id);
                Ok(json!({ "ok": true }))
            })?;
            Ok(Some(HttpResponse::json(200, &out)))
        }
        _ => Ok(None),
    }
}

fn save_group(
    state: &CoreState,
    ledger: &Mutex<HiringWorkspace>,
    actor: &str,
    team_id: &str,
    group_id: Option<String>,
    name: String,
    mut member_ids: Vec<String>,
) -> Result<Value, ApiError> {
    member_ids.sort();
    run_ledger(state, ledger, false, |ws| {
        require_team(ws, actor, team_id, true)?;
        let all_active = member_ids.iter().all(|uid| {
            ws.team_members
                .get(&member_key(team_id, uid))
                .is_some_and(|m| m.status == "active")
        });
        if !all_active {
            return Err(ApiError::forbidden(
                "현재 팀의 참여 중인 구성원만 그룹에 넣을 수 있어요.",
            ));
        }
        let dup = ws.team_groups.values().any(|g| {
            g.team_id == team_id
                && g.name == name
                && group_id.as_deref() != Some(g.id.as_str())
        });
        if dup {
            return Err(ApiError::conflict(
                "team_group_duplicate",
                "같은 이름의 그룹이 있어요.",
                None,
            ));
        }
        let id = match group_id {
            Some(gid) => {
                if !ws
                    .team_groups
                    .get(&gid)
                    .is_some_and(|g| g.team_id == team_id)
                {
                    return Err(ApiError::not_found("팀의 그룹을 찾을 수 없어요."));
                }
                gid
            }
            None => {
                let count = ws
                    .team_groups
                    .values()
                    .filter(|g| g.team_id == team_id)
                    .count();
                if count >= 50 {
                    return Err(too_many("팀당 그룹은 최대 50개예요."));
                }
                random_uuid_v4()
            }
        };
        ws.team_groups.insert(
            id.clone(),
            TeamGroupRecord {
                id: id.clone(),
                team_id: team_id.to_string(),
                name,
                member_ids,
            },
        );
        Ok(json!({ "id": id }))
    })
}
