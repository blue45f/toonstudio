#![forbid(unsafe_code)]
//! 창작자 면접·팀 회의실(`/api/collaborations/rooms*`) 9개 엔드포인트 구현.

use std::sync::Mutex;

use serde_json::{json, Value};

use crate::crypto::{format_iso8601_utc, random_uuid_v4, unix_timestamp_ms};
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::routes::domain_store::{run_ledger, Ledger};
use crate::routes::CoreState;
use crate::security_middleware::{database_unavailable_503, ApiError, RequestContext};

use super::model::{
    admission_key, bad_input, check_account_id, check_hiring_uuid, check_revision,
    check_strict_keys, check_trimmed_text, check_unique_strings, display_name_of, member_key,
    parse_instant_ms, parse_json_obj, parse_positive_query_u32, require_active_account,
    require_active_user, HiringWorkspace, InterviewApplicationRef, RoomAdmissionRecord,
    RoomMessageRecord, RoomRecord, DAY_MS,
};
use super::teams::require_team;

const MAX_ROOM_DURATION_MS: u64 = 4 * 3_600_000;
const LOBBY_EARLY_MS: u64 = 15 * 60_000;

fn too_many(msg: &str) -> ApiError {
    ApiError::new(
        429,
        json!({ "statusCode": 429, "error": "Too Many Requests", "message": msg }),
    )
}

fn load_application(
    state: &CoreState,
    ws: &HiringWorkspace,
    app_id: &str,
) -> Result<Option<InterviewApplicationRef>, ApiError> {
    if let Some(local) = ws.interview_applications.get(app_id) {
        return Ok(Some(local.clone()));
    }
    if let Some(pg) = &state.pg_read {
        let rows = pg
            .query(
                r#"SELECT a.id::text, a."postId"::text, p."userId"::text, a."userId"::text, a.status::text, (p."deletedAt" IS NOT NULL)
                   FROM creator_collab_application a JOIN creator_collab_post p ON p.id = a."postId"
                   WHERE a.id = $1 LIMIT 1"#,
                &[&app_id],
            )
            .map_err(|_| database_unavailable_503(HiringWorkspace::NAME))?;
        if let Some(r) = rows.first() {
            let unavail = || database_unavailable_503(HiringWorkspace::NAME);
            return Ok(Some(InterviewApplicationRef {
                application_id: r.try_get(0).map_err(|_| unavail())?,
                post_id: r.try_get(1).map_err(|_| unavail())?,
                post_owner_id: r.try_get(2).map_err(|_| unavail())?,
                applicant_id: r.try_get(3).map_err(|_| unavail())?,
                status: r.try_get(4).map_err(|_| unavail())?,
                post_deleted: r.try_get(5).map_err(|_| unavail())?,
            }));
        }
    }
    Ok(None)
}

fn check_room_scope(
    state: &CoreState,
    ws: &HiringWorkspace,
    actor: &str,
    room_id: &str,
) -> Result<(RoomRecord, RoomAdmissionRecord), ApiError> {
    let Some(room) = ws.rooms.get(room_id) else {
        return Err(ApiError::not_found("회의 초대를 찾을 수 없어요."));
    };
    if let Some(team_id) = room.team_id.as_deref() {
        require_team(ws, actor, team_id, false)?;
        let host_mem = ws
            .team_members
            .get(&member_key(team_id, &room.host_id))
            .is_some_and(|m| m.status == "active");
        let host_active = state
            .domain_profiles([room.host_id.as_str()], false)?
            .get(&room.host_id)
            .is_some_and(|p| p.active);
        if !host_mem || !host_active {
            return Err(ApiError::forbidden("호스트의 팀 참여가 종료되었어요."));
        }
    } else if let Some(app_id) = room.application_id.as_deref() {
        let app = load_application(state, ws, app_id)?
            .ok_or_else(|| ApiError::not_found("지원서를 찾을 수 없어요."))?;
        if app.post_deleted {
            return Err(ApiError::not_found("공고를 찾을 수 없어요."));
        }
        if !matches!(app.status.as_str(), "submitted" | "shortlisted")
            || app.post_owner_id != room.host_id
            || (actor != app.post_owner_id && actor != app.applicant_id)
        {
            return Err(ApiError::forbidden("현재 지원자 또는 해당 공고 작성자만 입장할 수 있어요."));
        }
        require_active_account(state, &room.host_id)?;
    }
    let Some(admission) = ws.room_admissions.get(&admission_key(room_id, actor)) else {
        return Err(ApiError::forbidden("현재 방에 초대된 계정만 이용할 수 있어요."));
    };
    if admission.status == "removed" {
        return Err(ApiError::forbidden("현재 방에 초대된 계정만 이용할 수 있어요."));
    }
    Ok((room.clone(), admission.clone()))
}

fn check_live(room: &RoomRecord, now_ms: u64, expected_epoch: Option<u32>) -> Result<(), ApiError> {
    if room.status == "ended" || room.ends_at_ms <= now_ms {
        return Err(ApiError::conflict("room_ended", "회의가 종료되었어요.", None));
    }
    if expected_epoch.is_some_and(|ep| ep != room.epoch) {
        return Err(ApiError::conflict(
            "room_epoch_mismatch",
            "방 상태가 변경되었어요. 다시 불러와 주세요.",
            None,
        ));
    }
    Ok(())
}

pub fn handle_rooms(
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
                let mut visible: Vec<&RoomRecord> = Vec::new();
                for room in ws.rooms.values() {
                    if !ws
                        .room_admissions
                        .get(&admission_key(&room.id, &actor))
                        .is_some_and(|a| a.status != "removed")
                    {
                        continue;
                    }
                    let parent_ok = if let Some(tid) = room.team_id.as_deref() {
                        ws.team_members
                            .get(&member_key(tid, &actor))
                            .is_some_and(|m| m.status == "active")
                    } else if let Some(aid) = room.application_id.as_deref() {
                        load_application(state, ws, aid)?.is_some_and(|a| {
                            !a.post_deleted
                                && matches!(a.status.as_str(), "submitted" | "shortlisted")
                                && (actor == a.applicant_id || actor == a.post_owner_id)
                        })
                    } else {
                        false
                    };
                    if parent_ok {
                        visible.push(room);
                    }
                }
                visible.sort_by_key(|a| std::cmp::Reverse(a.starts_at_ms));
                visible.truncate(100);
                Ok(Value::Array(
                    visible
                        .into_iter()
                        .map(|r| json!({
                            "id": r.id, "title": r.title, "kind": r.kind,
                            "startsAt": format_iso8601_utc(r.starts_at_ms),
                            "endsAt": format_iso8601_utc(r.ends_at_ms),
                        }))
                        .collect(),
                ))
            })?;
            Ok(Some(HttpResponse::json(200, &out)))
        }
        (Post, []) => create_room(state, ledger, req, ctx),
        (Get | Head, [id]) => {
            let actor = require_active_user(state, ctx)?;
            let room_id = check_hiring_uuid(id)?;
            let now = unix_timestamp_ms();
            let out = run_ledger(state, ledger, true, |ws| {
                let (room, admission) = check_room_scope(state, ws, &actor, &room_id)?;
                let is_host = room.host_id == actor;
                // 비호스트 참여자는 본인과 호스트 정보만 볼 수 있다.
                let mut rows: Vec<&RoomAdmissionRecord> = ws
                    .room_admissions
                    .values()
                    .filter(|a| a.room_id == room_id && (is_host || a.user_id == actor || a.user_id == room.host_id))
                    .collect();
                rows.sort_by(|a, b| a.user_id.cmp(&b.user_id));
                let profiles = state.domain_profiles(rows.iter().map(|a| a.user_id.as_str()), false)?;
                let participants: Vec<Value> = rows
                    .into_iter()
                    .map(|a| json!({
                        "userId": a.user_id,
                        "displayName": display_name_of(&profiles, &a.user_id),
                        "role": if a.user_id == room.host_id { "host" } else { "guest" },
                        "status": a.status,
                    }))
                    .collect();
                Ok(json!({
                    "id": room.id, "title": room.title, "kind": room.kind,
                    "hostId": room.host_id, "teamId": room.team_id, "applicationId": room.application_id,
                    "startsAt": format_iso8601_utc(room.starts_at_ms),
                    "endsAt": format_iso8601_utc(room.ends_at_ms),
                    "status": if room.ends_at_ms <= now { "ended" } else { room.status.as_str() },
                    "epoch": room.epoch, "myStatus": admission.status, "participants": participants,
                    "media": { "status": "not-configured", "recordingEnabled": false, "transcriptionEnabled": false }
                }))
            })?;
            Ok(Some(HttpResponse::json(200, &out)))
        }
        (Post, [id, action]) if action.eq_ignore_ascii_case("enter") || action.eq_ignore_ascii_case("leave") => {
            let actor = require_active_user(state, ctx)?;
            let room_id = check_hiring_uuid(id)?;
            let obj = parse_json_obj(&req.body)?;
            check_strict_keys(&obj, &["expectedEpoch"])?;
            let expected = check_revision(obj.get("expectedEpoch"), 1)?;
            let leave = action.eq_ignore_ascii_case("leave");
            let now = unix_timestamp_ms();
            let out = run_ledger(state, ledger, false, |ws| {
                let (room, admission) = check_room_scope(state, ws, &actor, &room_id)?;
                check_live(&room, now, Some(expected))?;
                if leave && actor == room.host_id {
                    return Err(ApiError::conflict("room_host_leave", "호스트는 회의 종료를 사용해 주세요.", None));
                }
                if !leave && room.starts_at_ms > now.saturating_add(LOBBY_EARLY_MS) {
                    return Err(ApiError::conflict("room_too_early", "시작 15분 전부터 대기실에 들어갈 수 있어요.", None));
                }
                let next_st = if leave {
                    "left"
                } else if admission.status == "admitted" {
                    "admitted"
                } else {
                    "waiting"
                };
                if let Some(adm) = ws.room_admissions.get_mut(&admission_key(&room_id, &actor)) {
                    adm.status = next_st.into();
                    adm.epoch = room.epoch;
                }
                Ok(json!({ "status": next_st, "epoch": room.epoch, "media": "not-configured" }))
            })?;
            Ok(Some(HttpResponse::json(201, &out)))
        }
        (Post, [id, sub]) if sub.eq_ignore_ascii_case("host") => host_action(state, ledger, req, ctx, id),
        (Get | Head, [id, sub]) if sub.eq_ignore_ascii_case("messages") => {
            let actor = require_active_user(state, ctx)?;
            let room_id = check_hiring_uuid(id)?;
            let epoch = parse_positive_query_u32(req.query_first("epoch"))?;
            let now = unix_timestamp_ms();
            let out = run_ledger(state, ledger, true, |ws| {
                let (room, admission) = check_room_scope(state, ws, &actor, &room_id)?;
                check_live(&room, now, Some(epoch))?;
                let (admitted, is_host) = (admission.status == "admitted", room.host_id == actor);
                let mut matched: Vec<&RoomMessageRecord> = ws
                    .room_messages
                    .iter()
                    .filter(|m| {
                        m.room_id == room_id
                            && m.epoch == epoch
                            && ((admitted && m.audience == "admitted")
                                || (m.audience == "lobby"
                                    && (is_host || m.user_id == actor || m.user_id == room.host_id)))
                    })
                    .collect();
                matched.sort_by(|a, b| b.created_at_ms.cmp(&a.created_at_ms).then_with(|| b.id.cmp(&a.id)));
                matched.truncate(100);
                matched.reverse();
                let profiles = state.domain_profiles(matched.iter().map(|m| m.user_id.as_str()), false)?;
                Ok(Value::Array(
                    matched
                        .into_iter()
                        .map(|m| json!({
                            "id": m.id, "userId": m.user_id,
                            "displayName": display_name_of(&profiles, &m.user_id),
                            "text": m.text, "createdAt": format_iso8601_utc(m.created_at_ms),
                        }))
                        .collect(),
                ))
            })?;
            Ok(Some(HttpResponse::json(200, &out)))
        }
        (Post, [id, sub]) if sub.eq_ignore_ascii_case("messages") => {
            let actor = require_active_user(state, ctx)?;
            let room_id = check_hiring_uuid(id)?;
            let obj = parse_json_obj(&req.body)?;
            check_strict_keys(&obj, &["expectedEpoch", "audience", "text"])?;
            let expected = check_revision(obj.get("expectedEpoch"), 1)?;
            let audience = match obj.get("audience").and_then(Value::as_str) {
                Some(a @ ("lobby" | "admitted")) => a.to_string(),
                _ => return Err(bad_input()),
            };
            let text = check_trimmed_text(obj.get("text"), 1, 2000)?;
            let now = unix_timestamp_ms();
            let out = run_ledger(state, ledger, false, |ws| {
                let (room, admission) = check_room_scope(state, ws, &actor, &room_id)?;
                check_live(&room, now, Some(expected))?;
                if admission.status != "admitted" && !(audience == "lobby" && admission.status == "waiting") {
                    return Err(ApiError::forbidden("호스트의 입장 승인이 필요해요."));
                }
                let recent = ws
                    .room_messages
                    .iter()
                    .filter(|m| m.room_id == room_id && m.user_id == actor && m.created_at_ms + 60_000 > now)
                    .count();
                let total = ws.room_messages.iter().filter(|m| m.room_id == room_id).count();
                if recent >= 20 || total >= 2000 {
                    return Err(too_many("메시지 한도에 도달했어요. 잠시 후 다시 시도해 주세요."));
                }
                let msg_id = random_uuid_v4();
                ws.room_messages.push(RoomMessageRecord {
                    id: msg_id.clone(), room_id, user_id: actor, epoch: room.epoch, audience, text, created_at_ms: now,
                });
                Ok(json!({ "id": msg_id }))
            })?;
            Ok(Some(HttpResponse::json(201, &out)))
        }
        (Post, [id, sub]) if sub.eq_ignore_ascii_case("media") => {
            let actor = require_active_user(state, ctx)?;
            let room_id = check_hiring_uuid(id)?;
            let obj = parse_json_obj(&req.body)?;
            check_strict_keys(&obj, &["expectedEpoch"])?;
            let expected = check_revision(obj.get("expectedEpoch"), 1)?;
            let now = unix_timestamp_ms();
            let _ = run_ledger(state, ledger, true, |ws| {
                let (room, _) = check_room_scope(state, ws, &actor, &room_id)?;
                check_live(&room, now, Some(expected))?;
                Err(ApiError::new(
                    503,
                    json!({
                        "statusCode": 503,
                        "error": "Service Unavailable",
                        "message": "음성·영상 제공자가 구성되지 않았어요. 대기실과 텍스트 대화만 사용할 수 있어요.",
                    }),
                ))
            })?;
            Ok(None)
        }
        _ => Ok(None),
    }
}

fn create_room(
    state: &CoreState,
    ledger: &Mutex<HiringWorkspace>,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<Option<HttpResponse>, ApiError> {
    let actor = require_active_user(state, ctx)?;
    let obj = parse_json_obj(&req.body)?;
    check_strict_keys(
        &obj,
        &["title", "kind", "applicationId", "teamId", "participantIds", "startsAt", "endsAt"],
    )?;
    let title = check_trimmed_text(obj.get("title"), 1, 100)?;
    let kind = match obj.get("kind").and_then(Value::as_str) {
        Some(k @ ("interview" | "meeting")) => k.to_string(),
        _ => return Err(bad_input()),
    };
    let app_id = match obj.get("applicationId") {
        Some(Value::Null) => None,
        Some(Value::String(s)) => Some(check_hiring_uuid(s)?),
        _ => return Err(bad_input()),
    };
    let team_id = match obj.get("teamId") {
        Some(Value::Null) => None,
        Some(Value::String(s)) => Some(check_hiring_uuid(s)?),
        _ => return Err(bad_input()),
    };
    let participant_ids = check_unique_strings(obj.get("participantIds"), 1, 11, 128)?;
    let (starts_at_ms, ends_at_ms) = (parse_instant_ms(obj.get("startsAt"))?, parse_instant_ms(obj.get("endsAt"))?);
    let shape_ok = if kind == "interview" {
        app_id.is_some() && team_id.is_none() && participant_ids.len() == 1
    } else {
        team_id.is_some() && app_id.is_none()
    };
    if !shape_ok || ends_at_ms <= starts_at_ms || ends_at_ms - starts_at_ms > MAX_ROOM_DURATION_MS {
        return Err(bad_input());
    }
    let now = unix_timestamp_ms();
    let out = run_ledger(state, ledger, false, |ws| {
        if participant_ids.iter().any(|p| p == &actor) {
            return Err(ApiError::conflict("room_host_duplicate", "호스트는 자동으로 포함돼요.", None));
        }
        if kind == "meeting" {
            let tid = team_id.as_deref().unwrap_or("");
            require_team(ws, &actor, tid, false)?;
            let profiles = state.domain_profiles(participant_ids.iter().map(String::as_str), false)?;
            let ok = participant_ids.iter().all(|uid| {
                ws.team_members.get(&member_key(tid, uid)).is_some_and(|m| m.status == "active")
                    && profiles.get(uid).is_some_and(|p| p.active)
            });
            if !ok {
                return Err(ApiError::forbidden("참여 중인 팀 구성원만 초대할 수 있어요."));
            }
        } else {
            let app = load_application(state, ws, app_id.as_deref().unwrap_or(""))?
                .ok_or_else(|| ApiError::not_found("지원서를 찾을 수 없어요."))?;
            if app.post_deleted {
                return Err(ApiError::not_found("공고를 찾을 수 없어요."));
            }
            if app.post_owner_id != actor {
                return Err(ApiError::forbidden("공고 작성자만 관리할 수 있어요."));
            }
            if !matches!(app.status.as_str(), "submitted" | "shortlisted")
                || participant_ids.first().map(String::as_str) != Some(app.applicant_id.as_str())
            {
                return Err(ApiError::forbidden("해당 지원자만 면접에 초대할 수 있어요."));
            }
        }
        let mut all_ids = Vec::with_capacity(participant_ids.len() + 1);
        all_ids.push(actor.clone());
        all_ids.extend(participant_ids);
        all_ids.sort();
        for uid in &all_ids {
            require_active_account(state, uid)?;
        }
        if starts_at_ms + 60_000 < now || starts_at_ms > now.saturating_add(90 * DAY_MS) || ends_at_ms <= now {
            return Err(ApiError::conflict("room_schedule_window", "현재부터 90일 이내 일정을 선택해 주세요.", None));
        }
        let collision = ws.rooms.values().any(|r| {
            r.status != "ended"
                && r.ends_at_ms > now
                && r.starts_at_ms < ends_at_ms
                && r.ends_at_ms > starts_at_ms
                && all_ids.iter().any(|uid| {
                    ws.room_admissions
                        .get(&admission_key(&r.id, uid))
                        .is_some_and(|a| !matches!(a.status.as_str(), "removed" | "left"))
                })
        });
        if collision {
            return Err(ApiError::conflict("room_schedule_collision", "참여자의 다른 회의와 시간이 겹쳐요.", None));
        }
        if ws.rooms.values().filter(|r| r.host_id == actor && r.created_at_ms + DAY_MS > now).count() >= 20 {
            return Err(too_many("하루 최대 20개 회의를 만들 수 있어요."));
        }
        let id = random_uuid_v4();
        ws.rooms.insert(
            id.clone(),
            RoomRecord {
                id: id.clone(), title, kind, host_id: actor.clone(), team_id, application_id: app_id,
                starts_at_ms, ends_at_ms, status: "scheduled".into(), epoch: 1, created_at_ms: now,
            },
        );
        for uid in all_ids {
            let st = if uid == actor { "admitted" } else { "invited" };
            ws.room_admissions.insert(
                admission_key(&id, &uid),
                RoomAdmissionRecord { room_id: id.clone(), user_id: uid, status: st.into(), epoch: 1 },
            );
        }
        Ok(json!({ "id": id }))
    })?;
    Ok(Some(HttpResponse::json(201, &out)))
}

fn host_action(
    state: &CoreState,
    ledger: &Mutex<HiringWorkspace>,
    req: &HttpRequest,
    ctx: &RequestContext,
    raw_id: &str,
) -> Result<Option<HttpResponse>, ApiError> {
    let actor = require_active_user(state, ctx)?;
    let room_id = check_hiring_uuid(raw_id)?;
    let obj = parse_json_obj(&req.body)?;
    check_strict_keys(&obj, &["expectedEpoch", "action", "targetAccountId"])?;
    let expected = check_revision(obj.get("expectedEpoch"), 1)?;
    let action = match obj.get("action").and_then(Value::as_str) {
        Some(a @ ("admit" | "remove" | "end")) => a.to_string(),
        _ => return Err(bad_input()),
    };
    let target = match obj.get("targetAccountId") {
        Some(Value::Null) => None,
        Some(Value::String(s)) => Some(check_account_id(s, false)?),
        _ => return Err(bad_input()),
    };
    let now = unix_timestamp_ms();
    let out = run_ledger(state, ledger, false, |ws| {
        let (room, _) = check_room_scope(state, ws, &actor, &room_id)?;
        check_live(&room, now, Some(expected))?;
        if room.host_id != actor {
            return Err(ApiError::forbidden("이 방의 호스트만 제어할 수 있어요."));
        }
        if action != "end" {
            let Some(tid) = target.as_deref().filter(|t| *t != actor) else {
                return Err(ApiError::conflict("room_target_required", "참여자를 선택해 주세요.", None));
            };
            let target_adm = if action == "admit" {
                let target_active = state
                    .domain_profiles([tid], false)?
                    .get(tid)
                    .is_some_and(|p| p.active);
                if !target_active {
                    return Err(ApiError::forbidden("초대 대상 계정이 비활성 상태예요."));
                }
                check_room_scope(state, ws, tid, &room_id)?.1
            } else {
                ws.room_admissions
                    .get(&admission_key(&room_id, tid))
                    .filter(|a| a.status != "removed")
                    .cloned()
                    .ok_or_else(|| ApiError::forbidden("현재 방에 초대된 계정만 이용할 수 있어요."))?
            };
            let ok = if action == "admit" {
                target_adm.status == "waiting"
            } else {
                matches!(target_adm.status.as_str(), "invited" | "waiting" | "admitted" | "left")
            };
            if !ok {
                return Err(ApiError::conflict("room_admission_changed", "대기·입장 상태가 변경되었어요.", None));
            }
            if let Some(adm) = ws.room_admissions.get_mut(&admission_key(&room_id, tid)) {
                adm.status = if action == "admit" { "admitted" } else { "removed" }.into();
            }
        }
        let next_epoch = room.epoch.saturating_add(1);
        if let Some(r) = ws.rooms.get_mut(&room_id) {
            r.epoch = next_epoch;
            r.status = if action == "end" { "ended" } else { "live" }.into();
        }
        for adm in ws.room_admissions.values_mut() {
            if adm.room_id == room_id {
                adm.epoch = next_epoch;
            }
        }
        Ok(json!({ "epoch": next_epoch, "media": "not-configured" }))
    })?;
    Ok(Some(HttpResponse::json(201, &out)))
}
