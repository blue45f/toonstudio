#![forbid(unsafe_code)]
//! 창작자 면접·팀 회의실(`0078`) 9개 라우트 PostgreSQL 17 직접 읽기/쓰기 저장소.
//! - **`meeting` 면접실은 `application.status IN ('submitted','shortlisted')`만 허용한다**(`0092` `'selected'` 제외).
//! - 락 순서(데드락 방지 DAG): `actor -> target -> parent(team|post) -> room -> admission`.
//! - 회의 생성 시 `[actor, ...participants].sort()` 순으로 `hiring-room-schedule:<id>` 자문 잠금을 획득한다.
//! - 음성·영상(`media`)은 제공자 미구성 상태로 항상 `503`을 반환한다.

use deadpool_postgres::Transaction;
use serde_json::{json, Value};

use crate::crypto::{format_iso8601_utc, random_uuid_v4};
use crate::pg_rw::{PgRwError, PgRwPool};
use crate::routes::collab_hiring::hiring_validation::parse_strict_instant_ms;
use crate::routes::collab_hiring::model::{bad_input, check_account_id, check_trimmed_text, check_unique_strings};

use super::{
    active_user_tx, api_error_to_pg_rw, conflict_err, decode_err, display_name, lock_post_tx,
    map_hiring_pg_error, require_non_empty_actor, require_uuid, sort_unique_ids, HiringStore,
    INACTIVE_ACCOUNT_MSG, SELECT_USER_STATUS_SHARE_SQL,
};

pub const MAX_ROOM_DURATION_MS: u64 = 4 * 3_600_000;
pub const MAX_ROOMS_PER_DAY: i32 = 20;
pub const MAX_MESSAGES_PER_MIN: i32 = 20;
pub const MAX_MESSAGES_PER_ROOM: i32 = 2_000;
pub const INTERVIEW_ALLOWED_APP_STATUSES: &[&str] = &["submitted", "shortlisted"];
pub const MEDIA_NOT_CONFIGURED_MSG: &str =
    "음성·영상 제공자가 구성되지 않았어요. 대기실과 텍스트 대화만 사용할 수 있어요.";

const ROOM_NOT_FOUND_MSG: &str = "회의 초대를 찾을 수 없어요.";
const TEAM_NOT_FOUND_MSG: &str = "참여 중인 팀을 찾을 수 없어요.";
const HOST_TEAM_ENDED_MSG: &str = "호스트의 팀 참여가 종료되었어요.";
const APPLICATION_NOT_FOUND_MSG: &str = "지원서를 찾을 수 없어요.";
const INTERVIEW_SCOPE_FORBIDDEN_MSG: &str = "현재 지원자 또는 해당 공고 작성자만 입장할 수 있어요.";
const INVITE_SCOPE_FORBIDDEN_MSG: &str = "현재 방에 초대된 계정만 이용할 수 있어요.";
const ROOM_ENDED_MSG: &str = "회의가 종료되었어요.";
const ROOM_EPOCH_MISMATCH_MSG: &str = "방 상태가 변경되었어요. 다시 불러와 주세요.";
const HOST_DUPLICATE_MSG: &str = "호스트는 자동으로 포함돼요.";
const TEAM_MEMBER_FORBIDDEN_MSG: &str = "참여 중인 팀 구성원만 초대할 수 있어요.";
const INTERVIEW_INVITE_FORBIDDEN_MSG: &str = "해당 지원자만 면접에 초대할 수 있어요.";
const SCHEDULE_WINDOW_MSG: &str = "현재부터 90일 이내 일정을 선택해 주세요.";
const SCHEDULE_COLLISION_MSG: &str = "참여자의 다른 회의와 시간이 겹쳐요.";
const DAILY_ROOM_LIMIT_MSG: &str = "하루 최대 20개 회의를 만들 수 있어요.";
const HOST_LEAVE_MSG: &str = "호스트는 회의 종료를 사용해 주세요.";
const TOO_EARLY_MSG: &str = "시작 15분 전부터 대기실에 들어갈 수 있어요.";
const HOST_ONLY_MSG: &str = "이 방의 호스트만 제어할 수 있어요.";
const TARGET_REQUIRED_MSG: &str = "참여자를 선택해 주세요.";
const TARGET_INACTIVE_MSG: &str = "초대 대상 계정이 비활성 상태예요.";
const ADMISSION_CHANGED_MSG: &str = "대기·입장 상태가 변경되었어요.";
const MESSAGE_ADMIT_REQUIRED_MSG: &str = "호스트의 입장 승인이 필요해요.";
const MESSAGE_LIMIT_MSG: &str = "메시지 한도에 도달했어요. 잠시 후 다시 시도해 주세요.";

const SELECT_ROOM_REF_SQL: &str =
    r#"SELECT host_id::text, team_id::text, application_id::text FROM public.creator_hiring_room WHERE id = $1::text"#;
const LOCK_TEAM_SQL: &str =
    r#"SELECT id::text FROM public.creator_hiring_team WHERE id = $1::text FOR UPDATE"#;
const SELECT_TEAM_ACTIVE_MEMBER_SQL: &str =
    r#"SELECT user_id::text FROM public.creator_hiring_team_member WHERE team_id = $1::text AND user_id = $2::text AND status = 'active'"#;
const SELECT_TEAM_ACTIVE_HOST_SQL: &str = r#"SELECT m.user_id::text FROM public.creator_hiring_team_member m
JOIN public."user" u ON u.id = m.user_id AND u.status = 'active'
WHERE m.team_id = $1::text AND m.user_id = $2::text AND m.status = 'active'"#;
const SELECT_TEAM_ACTIVE_MEMBERS_SQL: &str = r#"SELECT m.user_id::text FROM public.creator_hiring_team_member m
JOIN public."user" u ON u.id = m.user_id AND u.status = 'active'
WHERE m.team_id = $1::text AND m.status = 'active' AND m.user_id = ANY($2::text[])"#;
const SELECT_TEAM_READ_PRECHECK_SQL: &str = r#"SELECT t.id::text FROM public.creator_hiring_team t
JOIN public.creator_hiring_team_member m ON m.team_id = t.id
WHERE t.id = $1::text AND m.user_id = $2::text AND m.status = 'active'"#;
const SELECT_APPLICATION_SQL: &str =
    r#"SELECT "postId"::text, "userId"::text, status::text FROM public.creator_collab_application WHERE id = $1::text"#;
const SELECT_APPLICATION_POST_PRECHECK_SQL: &str = r#"SELECT a."postId"::text, a."userId"::text, a.status::text, p."userId"::text, (p."deletedAt" IS NOT NULL)
FROM public.creator_collab_application a JOIN public.creator_collab_post p ON p.id = a."postId" WHERE a.id = $1::text"#;
const SELECT_INTERVIEW_ELIGIBLE_SQL: &str =
    r#"SELECT id::text FROM public.creator_collab_application WHERE id = $1::text AND status IN ('submitted', 'shortlisted')"#;
const ADVISORY_LOCK_ROOM_SCHEDULE_SQL: &str =
    "SELECT pg_advisory_xact_lock(hashtextextended($1::text, 0))";
const CHECK_SCHEDULE_WINDOW_SQL: &str = r#"SELECT
  ($1::text::timestamptz < clock_timestamp() - interval '60 seconds') AS too_past,
  ($1::text::timestamptz > clock_timestamp() + interval '90 days') AS too_far,
  ($2::text::timestamptz <= clock_timestamp()) AS already_ended"#;
const CHECK_SCHEDULE_COLLISION_SQL: &str = r#"SELECT r.id::text FROM public.creator_hiring_room r
JOIN public.creator_hiring_admission a ON a.room_id = r.id
WHERE a.user_id = ANY($1::text[]) AND a.status NOT IN ('removed', 'left')
  AND r.status <> 'ended' AND r.ends_at > clock_timestamp()
  AND r.starts_at < $3::text::timestamptz AND r.ends_at > $2::text::timestamptz LIMIT 1"#;
const COUNT_DAILY_ROOMS_SQL: &str =
    r#"SELECT count(*)::int4 FROM public.creator_hiring_room WHERE host_id = $1::text AND created_at > now() - interval '24 hours'"#;
const INSERT_ROOM_SQL: &str = r#"INSERT INTO public.creator_hiring_room
  (id, title, kind, host_id, team_id, application_id, starts_at, ends_at)
VALUES ($1::text, $2::text, $3::text, $4::text, $5::text, $6::text, $7::text::timestamptz, $8::text::timestamptz)"#;
const INSERT_ADMISSION_SQL: &str =
    r#"INSERT INTO public.creator_hiring_admission (room_id, user_id, status) VALUES ($1::text, $2::text, $3::text)"#;
const LOCK_ROOM_SQL: &str = r#"SELECT
  id::text, title, kind::text, host_id::text, team_id::text, application_id::text,
  to_char((starts_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  to_char((ends_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  status::text, epoch, (ends_at <= clock_timestamp()) AS ended_by_clock,
  (starts_at > clock_timestamp() + interval '15 minutes') AS too_early
FROM public.creator_hiring_room WHERE id = $1::text FOR UPDATE"#;
const LOCK_ADMISSION_SQL: &str =
    r#"SELECT status::text, epoch FROM public.creator_hiring_admission WHERE room_id = $1::text AND user_id = $2::text FOR UPDATE"#;
const LIST_ROOMS_SQL: &str = r#"SELECT
  r.id::text, r.title, r.kind::text,
  to_char((r.starts_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  to_char((r.ends_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
FROM public.creator_hiring_room r JOIN public.creator_hiring_admission a ON a.room_id = r.id
WHERE a.user_id = $1::text AND a.status <> 'removed' AND (
  (r.team_id IS NOT NULL AND EXISTS (SELECT 1 FROM public.creator_hiring_team_member m WHERE m.team_id = r.team_id AND m.user_id = $1::text AND m.status = 'active'))
  OR (r.application_id IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.creator_collab_application x JOIN public.creator_collab_post p ON p.id = x."postId"
    WHERE x.id = r.application_id AND x.status IN ('submitted', 'shortlisted') AND p."deletedAt" IS NULL
      AND ($1::text = x."userId" OR $1::text = p."userId"))))
ORDER BY r.starts_at DESC LIMIT 100"#;
const LIST_PARTICIPANTS_SQL: &str = r#"SELECT a.user_id::text, u.name::text, a.status::text
FROM public.creator_hiring_admission a JOIN public."user" u ON u.id = a.user_id
WHERE a.room_id = $1::text AND ($2::bool OR a.user_id = $3::text OR a.user_id = $4::text) ORDER BY a.user_id ASC"#;
const UPDATE_MY_ADMISSION_SQL: &str =
    r#"UPDATE public.creator_hiring_admission SET status = $3::text, epoch = $4::int4 WHERE room_id = $1::text AND user_id = $2::text"#;
const UPDATE_TARGET_ADMISSION_SQL: &str =
    r#"UPDATE public.creator_hiring_admission SET status = $3::text WHERE room_id = $1::text AND user_id = $2::text AND status = ANY($4::text[]) RETURNING user_id::text"#;
const BUMP_ROOM_EPOCH_SQL: &str =
    r#"UPDATE public.creator_hiring_room SET epoch = epoch + 1, status = $2::text WHERE id = $1::text"#;
const BUMP_ALL_ADMISSIONS_EPOCH_SQL: &str =
    r#"UPDATE public.creator_hiring_admission SET epoch = $2::int4 WHERE room_id = $1::text"#;
const LIST_MESSAGES_SQL: &str = r#"SELECT
  m.id::text, m.user_id::text, u.name::text, m.text,
  to_char((m.created_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
FROM public.creator_hiring_room_message m JOIN public."user" u ON u.id = m.user_id
WHERE m.room_id = $1::text AND m.epoch = $2::int4
  AND (($3::bool AND m.audience = 'admitted') OR (m.audience = 'lobby' AND ($4::bool OR m.user_id = $5::text OR m.user_id = $6::text)))
ORDER BY m.created_at DESC, m.id DESC LIMIT 100"#;
const COUNT_ROOM_MESSAGES_SQL: &str = r#"SELECT
  count(*) FILTER (WHERE user_id = $2::text AND created_at > now() - interval '1 minute')::int4 AS recent,
  count(*)::int4 AS total
FROM public.creator_hiring_room_message WHERE room_id = $1::text"#;
const INSERT_MESSAGE_SQL: &str =
    r#"INSERT INTO public.creator_hiring_room_message (id, room_id, user_id, epoch, audience, text) VALUES ($1::text, $2::text, $3::text, $4::int4, $5::text, $6::text)"#;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CreateRoomInput {
    pub title: String,
    pub kind: String,
    pub application_id: Option<String>,
    pub team_id: Option<String>,
    pub participant_ids: Vec<String>,
    pub starts_at: String,
    pub ends_at: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct HostActionInput {
    pub expected_epoch: i32,
    pub action: String,
    pub target_account_id: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RoomMessageInput {
    pub expected_epoch: i32,
    pub audience: String,
    pub text: String,
}

struct RoomRef { host_id: String, team_id: Option<String>, application_id: Option<String> }

struct LockedRoom {
    id: String, title: String, kind: String, host_id: String,
    team_id: Option<String>, application_id: Option<String>,
    starts_at: String, ends_at: String, status: String,
    epoch: i32, ended_by_clock: bool, too_early: bool,
}

pub fn is_interview_eligible_status(status: &str) -> bool {
    INTERVIEW_ALLOWED_APP_STATUSES.contains(&status)
}

pub fn media_not_configured_error() -> PgRwError {
    PgRwError::Unavailable(MEDIA_NOT_CONFIGURED_MSG.to_string())
}

fn validate_epoch(epoch: i32) -> Result<i32, PgRwError> {
    if epoch >= 1 { Ok(epoch) } else { Err(api_error_to_pg_rw(bad_input())) }
}

pub fn validate_create_room_input(input: &CreateRoomInput) -> Result<CreateRoomInput, PgRwError> {
    let title = check_trimmed_text(Some(&Value::String(input.title.clone())), 1, 100).map_err(api_error_to_pg_rw)?;
    if !matches!(input.kind.as_str(), "interview" | "meeting") {
        return Err(api_error_to_pg_rw(bad_input()));
    }
    let app_id = input.application_id.as_deref().map(|s| require_uuid(s, "잘못된 요청이에요.")).transpose()?;
    let team_id = input.team_id.as_deref().map(|s| require_uuid(s, "잘못된 요청이에요.")).transpose()?;
    let ids_val = Value::Array(input.participant_ids.iter().cloned().map(Value::String).collect());
    let participant_ids = check_unique_strings(Some(&ids_val), 1, 11, 128).map_err(api_error_to_pg_rw)?;
    let (start_ms, end_ms) = (
        parse_strict_instant_ms(&input.starts_at).map_err(api_error_to_pg_rw)?,
        parse_strict_instant_ms(&input.ends_at).map_err(api_error_to_pg_rw)?,
    );
    let shape_ok = if input.kind == "interview" {
        app_id.is_some() && team_id.is_none() && participant_ids.len() == 1
    } else {
        team_id.is_some() && app_id.is_none()
    };
    if !shape_ok || end_ms <= start_ms || end_ms - start_ms > MAX_ROOM_DURATION_MS {
        return Err(api_error_to_pg_rw(bad_input()));
    }
    Ok(CreateRoomInput {
        title, kind: input.kind.clone(), application_id: app_id, team_id, participant_ids,
        starts_at: format_iso8601_utc(start_ms), ends_at: format_iso8601_utc(end_ms),
    })
}

pub fn validate_host_action_input(input: &HostActionInput) -> Result<HostActionInput, PgRwError> {
    let expected_epoch = validate_epoch(input.expected_epoch)?;
    if !matches!(input.action.as_str(), "admit" | "remove" | "end") {
        return Err(api_error_to_pg_rw(bad_input()));
    }
    let target_account_id = input
        .target_account_id
        .as_deref()
        .map(|s| check_account_id(s, false))
        .transpose()
        .map_err(api_error_to_pg_rw)?;
    Ok(HostActionInput { expected_epoch, action: input.action.clone(), target_account_id })
}

pub fn validate_message_input(input: &RoomMessageInput) -> Result<RoomMessageInput, PgRwError> {
    let expected_epoch = validate_epoch(input.expected_epoch)?;
    if !matches!(input.audience.as_str(), "lobby" | "admitted") {
        return Err(api_error_to_pg_rw(bad_input()));
    }
    let text = check_trimmed_text(Some(&Value::String(input.text.clone())), 1, 2_000).map_err(api_error_to_pg_rw)?;
    Ok(RoomMessageInput { expected_epoch, audience: input.audience.clone(), text })
}

fn check_live(room: &LockedRoom, expected_epoch: Option<i32>) -> Result<(), PgRwError> {
    if room.status == "ended" || room.ended_by_clock {
        return Err(conflict_err(Some("room_ended"), ROOM_ENDED_MSG));
    }
    if expected_epoch.is_some_and(|ep| ep != room.epoch) {
        return Err(conflict_err(Some("room_epoch_mismatch"), ROOM_EPOCH_MISMATCH_MSG));
    }
    Ok(())
}

async fn lock_user_status_tx(tx: &Transaction<'_>, user_id: &str) -> Result<Option<String>, PgRwError> {
    let row = tx.query_opt(SELECT_USER_STATUS_SHARE_SQL, &[&user_id]).await.map_err(map_hiring_pg_error)?;
    row.map(|r| r.try_get(0)).transpose().map_err(decode_err)
}

async fn verify_parent_scope_locked_tx(
    tx: &Transaction<'_>,
    room_ref: &RoomRef,
    member_id: &str,
    host_active: bool,
) -> Result<(), PgRwError> {
    if let Some(team_id) = room_ref.team_id.as_deref() {
        let team = tx.query_opt(LOCK_TEAM_SQL, &[&team_id]).await.map_err(map_hiring_pg_error)?;
        let member = tx.query_opt(SELECT_TEAM_ACTIVE_MEMBER_SQL, &[&team_id, &member_id]).await.map_err(map_hiring_pg_error)?;
        if team.is_none() || member.is_none() {
            return Err(PgRwError::NotFound(TEAM_NOT_FOUND_MSG.to_string()));
        }
        let host_mem = tx.query_opt(SELECT_TEAM_ACTIVE_HOST_SQL, &[&team_id, &room_ref.host_id]).await.map_err(map_hiring_pg_error)?;
        if !host_active || host_mem.is_none() {
            return Err(PgRwError::Forbidden(HOST_TEAM_ENDED_MSG.to_string()));
        }
    } else if let Some(app_id) = room_ref.application_id.as_deref() {
        let app = tx.query_opt(SELECT_APPLICATION_SQL, &[&app_id]).await.map_err(map_hiring_pg_error)?
            .ok_or_else(|| PgRwError::NotFound(APPLICATION_NOT_FOUND_MSG.to_string()))?;
        let (post_id, applicant_id): (String, String) = (app.try_get(0).map_err(decode_err)?, app.try_get(1).map_err(decode_err)?);
        let post = lock_post_tx(tx, &post_id).await?;
        let eligible = tx.query_opt(SELECT_INTERVIEW_ELIGIBLE_SQL, &[&app_id]).await.map_err(map_hiring_pg_error)?;
        if eligible.is_none() || post.user_id != room_ref.host_id || (member_id != post.user_id && member_id != applicant_id) {
            return Err(PgRwError::Forbidden(INTERVIEW_SCOPE_FORBIDDEN_MSG.to_string()));
        }
        if !host_active {
            return Err(PgRwError::Unauthorized(INACTIVE_ACCOUNT_MSG.to_string()));
        }
    } else {
        return Err(PgRwError::NotFound(ROOM_NOT_FOUND_MSG.to_string()));
    }
    Ok(())
}

/// 락 순서: `actor -> target -> parent(team|post) -> room -> admission`.
async fn scope_tx(
    tx: &Transaction<'_>,
    actor: &str,
    room_id: &str,
    target_for_host_action: Option<&str>,
) -> Result<(LockedRoom, String, Option<String>), PgRwError> {
    active_user_tx(tx, actor).await?;
    let target_status = match target_for_host_action {
        Some(target) => lock_user_status_tx(tx, target).await?,
        None => None,
    };
    let rref = tx.query_opt(SELECT_ROOM_REF_SQL, &[&room_id]).await.map_err(map_hiring_pg_error)?
        .ok_or_else(|| PgRwError::NotFound(ROOM_NOT_FOUND_MSG.to_string()))?;
    let room_ref = RoomRef {
        host_id: rref.try_get(0).map_err(decode_err)?,
        team_id: rref.try_get(1).map_err(decode_err)?,
        application_id: rref.try_get(2).map_err(decode_err)?,
    };
    let host_active = if room_ref.host_id == actor {
        true
    } else if target_for_host_action == Some(room_ref.host_id.as_str()) {
        target_status.as_deref() == Some("active")
    } else {
        lock_user_status_tx(tx, &room_ref.host_id).await?.as_deref() == Some("active")
    };
    verify_parent_scope_locked_tx(tx, &room_ref, actor, host_active).await?;
    let rrow = tx.query_opt(LOCK_ROOM_SQL, &[&room_id]).await.map_err(map_hiring_pg_error)?
        .ok_or_else(|| PgRwError::NotFound(ROOM_NOT_FOUND_MSG.to_string()))?;
    let room = LockedRoom {
        id: rrow.try_get(0).map_err(decode_err)?, title: rrow.try_get(1).map_err(decode_err)?,
        kind: rrow.try_get(2).map_err(decode_err)?, host_id: rrow.try_get(3).map_err(decode_err)?,
        team_id: rrow.try_get(4).map_err(decode_err)?, application_id: rrow.try_get(5).map_err(decode_err)?,
        starts_at: rrow.try_get(6).map_err(decode_err)?, ends_at: rrow.try_get(7).map_err(decode_err)?,
        status: rrow.try_get(8).map_err(decode_err)?, epoch: rrow.try_get(9).map_err(decode_err)?,
        ended_by_clock: rrow.try_get(10).map_err(decode_err)?, too_early: rrow.try_get(11).map_err(decode_err)?,
    };
    let adm = tx.query_opt(LOCK_ADMISSION_SQL, &[&room_id, &actor]).await.map_err(map_hiring_pg_error)?
        .ok_or_else(|| PgRwError::Forbidden(INVITE_SCOPE_FORBIDDEN_MSG.to_string()))?;
    let my_status: String = adm.try_get(0).map_err(decode_err)?;
    if my_status == "removed" {
        return Err(PgRwError::Forbidden(INVITE_SCOPE_FORBIDDEN_MSG.to_string()));
    }
    Ok((room, my_status, target_status))
}

async fn verify_target_parent_without_relock_tx(
    tx: &Transaction<'_>,
    room: &LockedRoom,
    target: &str,
) -> Result<(), PgRwError> {
    if let Some(team_id) = room.team_id.as_deref() {
        let member = tx.query_opt(SELECT_TEAM_ACTIVE_MEMBER_SQL, &[&team_id, &target]).await.map_err(map_hiring_pg_error)?;
        return if member.is_some() { Ok(()) } else { Err(PgRwError::NotFound(TEAM_NOT_FOUND_MSG.to_string())) };
    }
    if let Some(app_id) = room.application_id.as_deref() {
        let app = tx.query_opt(SELECT_APPLICATION_SQL, &[&app_id]).await.map_err(map_hiring_pg_error)?
            .ok_or_else(|| PgRwError::NotFound(APPLICATION_NOT_FOUND_MSG.to_string()))?;
        let (applicant_id, status): (String, String) = (app.try_get(1).map_err(decode_err)?, app.try_get(2).map_err(decode_err)?);
        return if is_interview_eligible_status(&status) && target == applicant_id {
            Ok(())
        } else {
            Err(PgRwError::Forbidden(INTERVIEW_SCOPE_FORBIDDEN_MSG.to_string()))
        };
    }
    Err(PgRwError::NotFound(ROOM_NOT_FOUND_MSG.to_string()))
}

/// 1. `GET /api/collaborations/rooms`
pub fn list_rooms(pool: &PgRwPool, raw_actor_id: &str) -> Result<Value, PgRwError> {
    let actor = require_non_empty_actor(raw_actor_id)?;
    HiringStore::tx(pool, move |tx| {
        Box::pin(async move {
            active_user_tx(tx, &actor).await?;
            let rows = tx.query(LIST_ROOMS_SQL, &[&actor]).await.map_err(map_hiring_pg_error)?;
            let mut items = Vec::with_capacity(rows.len());
            for row in &rows {
                items.push(json!({
                    "id": row.try_get::<_, String>(0).map_err(decode_err)?,
                    "title": row.try_get::<_, String>(1).map_err(decode_err)?,
                    "kind": row.try_get::<_, String>(2).map_err(decode_err)?,
                    "startsAt": row.try_get::<_, String>(3).map_err(decode_err)?,
                    "endsAt": row.try_get::<_, String>(4).map_err(decode_err)?,
                }));
            }
            Ok(Value::Array(items))
        })
    })
}

/// 2. `POST /api/collaborations/rooms`
pub fn create_room(pool: &PgRwPool, raw_actor_id: &str, raw_input: &CreateRoomInput) -> Result<Value, PgRwError> {
    let actor = require_non_empty_actor(raw_actor_id)?;
    let input = validate_create_room_input(raw_input)?;
    if input.participant_ids.iter().any(|p| p == &actor) {
        return Err(conflict_err(Some("room_host_duplicate"), HOST_DUPLICATE_MSG));
    }
    let all_ids = sort_unique_ids(std::iter::once(actor.as_str()).chain(input.participant_ids.iter().map(String::as_str)));
    let room_id = random_uuid_v4();
    HiringStore::tx(pool, move |tx| {
        Box::pin(async move {
            active_user_tx(tx, &actor).await?;
            // 잠금 전 비잠금 사전 인가 검증으로 타 계정 존재 여부 유출을 차단한다.
            if input.kind == "meeting" {
                let tid = input.team_id.as_deref().unwrap_or("");
                if tx.query_opt(SELECT_TEAM_READ_PRECHECK_SQL, &[&tid, &actor]).await.map_err(map_hiring_pg_error)?.is_none() {
                    return Err(PgRwError::NotFound(TEAM_NOT_FOUND_MSG.to_string()));
                }
            } else {
                let aid = input.application_id.as_deref().unwrap_or("");
                let pre = tx.query_opt(SELECT_APPLICATION_POST_PRECHECK_SQL, &[&aid]).await.map_err(map_hiring_pg_error)?
                    .ok_or_else(|| PgRwError::NotFound(APPLICATION_NOT_FOUND_MSG.to_string()))?;
                let (applicant_id, app_status, post_owner_id, post_deleted): (String, String, String, bool) = (
                    pre.try_get(1).map_err(decode_err)?, pre.try_get(2).map_err(decode_err)?,
                    pre.try_get(3).map_err(decode_err)?, pre.try_get(4).map_err(decode_err)?,
                );
                if post_deleted {
                    return Err(PgRwError::NotFound("공고를 찾을 수 없어요.".to_string()));
                }
                if post_owner_id != actor {
                    return Err(PgRwError::Forbidden("공고 작성자만 관리할 수 있어요.".to_string()));
                }
                if !is_interview_eligible_status(&app_status) || input.participant_ids.first().map(String::as_str) != Some(applicant_id.as_str()) {
                    return Err(PgRwError::Forbidden(INTERVIEW_INVITE_FORBIDDEN_MSG.to_string()));
                }
            }
            // `[actor, ...participants].sort()` 순서로 사용자 행·스케줄 자문 잠금을 획득한다.
            for uid in &all_ids {
                if uid != &actor { active_user_tx(tx, uid).await?; }
                let lock_key = format!("hiring-room-schedule:{uid}");
                tx.execute(ADVISORY_LOCK_ROOM_SCHEDULE_SQL, &[&lock_key]).await.map_err(map_hiring_pg_error)?;
            }
            if input.kind == "meeting" {
                let tid = input.team_id.as_deref().unwrap_or("");
                let team = tx.query_opt(LOCK_TEAM_SQL, &[&tid]).await.map_err(map_hiring_pg_error)?;
                let actor_mem = tx.query_opt(SELECT_TEAM_ACTIVE_MEMBER_SQL, &[&tid, &actor]).await.map_err(map_hiring_pg_error)?;
                if team.is_none() || actor_mem.is_none() {
                    return Err(PgRwError::NotFound(TEAM_NOT_FOUND_MSG.to_string()));
                }
                let members = tx.query(SELECT_TEAM_ACTIVE_MEMBERS_SQL, &[&tid, &input.participant_ids]).await.map_err(map_hiring_pg_error)?;
                if members.len() != input.participant_ids.len() {
                    return Err(PgRwError::Forbidden(TEAM_MEMBER_FORBIDDEN_MSG.to_string()));
                }
            } else {
                let aid = input.application_id.as_deref().unwrap_or("");
                let app = tx.query_opt(SELECT_APPLICATION_SQL, &[&aid]).await.map_err(map_hiring_pg_error)?
                    .ok_or_else(|| PgRwError::NotFound(APPLICATION_NOT_FOUND_MSG.to_string()))?;
                let (post_id, applicant_id): (String, String) = (app.try_get(0).map_err(decode_err)?, app.try_get(1).map_err(decode_err)?);
                let post = lock_post_tx(tx, &post_id).await?;
                if post.user_id != actor {
                    return Err(PgRwError::Forbidden("공고 작성자만 관리할 수 있어요.".to_string()));
                }
                let eligible = tx.query_opt(SELECT_INTERVIEW_ELIGIBLE_SQL, &[&aid]).await.map_err(map_hiring_pg_error)?;
                if eligible.is_none() || input.participant_ids.first().map(String::as_str) != Some(applicant_id.as_str()) {
                    return Err(PgRwError::Forbidden(INTERVIEW_INVITE_FORBIDDEN_MSG.to_string()));
                }
            }
            let win = tx.query_one(CHECK_SCHEDULE_WINDOW_SQL, &[&input.starts_at, &input.ends_at]).await.map_err(map_hiring_pg_error)?;
            if win.try_get::<_, bool>(0).map_err(decode_err)? || win.try_get::<_, bool>(1).map_err(decode_err)? || win.try_get::<_, bool>(2).map_err(decode_err)? {
                return Err(conflict_err(Some("room_schedule_window"), SCHEDULE_WINDOW_MSG));
            }
            if tx.query_opt(CHECK_SCHEDULE_COLLISION_SQL, &[&all_ids, &input.starts_at, &input.ends_at]).await.map_err(map_hiring_pg_error)?.is_some() {
                return Err(conflict_err(Some("room_schedule_collision"), SCHEDULE_COLLISION_MSG));
            }
            if tx.query_one(COUNT_DAILY_ROOMS_SQL, &[&actor]).await.map_err(map_hiring_pg_error)?.try_get::<_, i32>(0).map_err(decode_err)? >= MAX_ROOMS_PER_DAY {
                return Err(PgRwError::RateLimited(DAILY_ROOM_LIMIT_MSG.to_string()));
            }
            tx.execute(INSERT_ROOM_SQL, &[&room_id, &input.title, &input.kind, &actor, &input.team_id, &input.application_id, &input.starts_at, &input.ends_at])
                .await.map_err(map_hiring_pg_error)?;
            for uid in &all_ids {
                let st = if uid == &actor { "admitted" } else { "invited" };
                tx.execute(INSERT_ADMISSION_SQL, &[&room_id, uid, &st]).await.map_err(map_hiring_pg_error)?;
            }
            Ok(json!({ "id": room_id }))
        })
    })
}

/// 3. `GET /api/collaborations/rooms/:id`
pub fn get_room(pool: &PgRwPool, raw_actor_id: &str, raw_room_id: &str) -> Result<Value, PgRwError> {
    let actor = require_non_empty_actor(raw_actor_id)?;
    let room_id = require_uuid(raw_room_id, "잘못된 요청이에요.")?;
    HiringStore::tx(pool, move |tx| {
        Box::pin(async move {
            let (room, my_status, _) = scope_tx(tx, &actor, &room_id, None).await?;
            let is_host = room.host_id == actor;
            let rows = tx.query(LIST_PARTICIPANTS_SQL, &[&room_id, &is_host, &actor, &room.host_id]).await.map_err(map_hiring_pg_error)?;
            let mut participants = Vec::with_capacity(rows.len());
            for row in &rows {
                let uid: String = row.try_get(0).map_err(decode_err)?;
                let name: Option<String> = row.try_get(1).map_err(decode_err)?;
                participants.push(json!({
                    "userId": uid,
                    "displayName": display_name(name.as_deref()),
                    "role": if uid == room.host_id { "host" } else { "guest" },
                    "status": row.try_get::<_, String>(2).map_err(decode_err)?,
                }));
            }
            Ok(json!({
                "id": room.id, "title": room.title, "kind": room.kind,
                "hostId": room.host_id, "teamId": room.team_id, "applicationId": room.application_id,
                "startsAt": room.starts_at, "endsAt": room.ends_at,
                "status": if room.ended_by_clock { "ended" } else { room.status.as_str() },
                "epoch": room.epoch, "myStatus": my_status, "participants": participants,
                "media": { "status": "not-configured", "recordingEnabled": false, "transcriptionEnabled": false },
            }))
        })
    })
}

fn enter_or_leave(pool: &PgRwPool, raw_actor_id: &str, raw_room_id: &str, expected_epoch: i32, leave: bool) -> Result<Value, PgRwError> {
    let actor = require_non_empty_actor(raw_actor_id)?;
    let room_id = require_uuid(raw_room_id, "잘못된 요청이에요.")?;
    let expected = validate_epoch(expected_epoch)?;
    HiringStore::tx(pool, move |tx| {
        Box::pin(async move {
            let (room, my_status, _) = scope_tx(tx, &actor, &room_id, None).await?;
            check_live(&room, Some(expected))?;
            if leave && actor == room.host_id {
                return Err(conflict_err(Some("room_host_leave"), HOST_LEAVE_MSG));
            }
            if !leave && room.too_early {
                return Err(conflict_err(Some("room_too_early"), TOO_EARLY_MSG));
            }
            let next = if leave { "left" } else if my_status == "admitted" { "admitted" } else { "waiting" };
            tx.execute(UPDATE_MY_ADMISSION_SQL, &[&room_id, &actor, &next, &room.epoch]).await.map_err(map_hiring_pg_error)?;
            Ok(json!({ "status": next, "epoch": room.epoch, "media": "not-configured" }))
        })
    })
}

/// 4. `POST /api/collaborations/rooms/:id/enter`
pub fn enter_room(pool: &PgRwPool, raw_actor_id: &str, raw_room_id: &str, expected_epoch: i32) -> Result<Value, PgRwError> {
    enter_or_leave(pool, raw_actor_id, raw_room_id, expected_epoch, false)
}

/// 5. `POST /api/collaborations/rooms/:id/leave`
pub fn leave_room(pool: &PgRwPool, raw_actor_id: &str, raw_room_id: &str, expected_epoch: i32) -> Result<Value, PgRwError> {
    enter_or_leave(pool, raw_actor_id, raw_room_id, expected_epoch, true)
}

/// 6. `POST /api/collaborations/rooms/:id/host` (`actor -> target -> parent -> room -> admission`)
pub fn host_action(pool: &PgRwPool, raw_actor_id: &str, raw_room_id: &str, raw_input: &HostActionInput) -> Result<Value, PgRwError> {
    let actor = require_non_empty_actor(raw_actor_id)?;
    let room_id = require_uuid(raw_room_id, "잘못된 요청이에요.")?;
    let input = validate_host_action_input(raw_input)?;
    let target_opt = if input.action == "end" {
        None
    } else {
        Some(input.target_account_id.clone().filter(|t| t != &actor)
            .ok_or_else(|| conflict_err(Some("room_target_required"), TARGET_REQUIRED_MSG))?)
    };
    HiringStore::tx(pool, move |tx| {
        Box::pin(async move {
            let (room, _, target_status) = scope_tx(tx, &actor, &room_id, target_opt.as_deref()).await?;
            check_live(&room, Some(input.expected_epoch))?;
            if room.host_id != actor {
                return Err(PgRwError::Forbidden(HOST_ONLY_MSG.to_string()));
            }
            if let Some(target) = target_opt.as_deref() {
                if input.action == "admit" {
                    if target_status.as_deref() != Some("active") {
                        return Err(PgRwError::Forbidden(TARGET_INACTIVE_MSG.to_string()));
                    }
                    verify_target_parent_without_relock_tx(tx, &room, target).await?;
                }
                let allowed: Vec<String> = if input.action == "admit" {
                    vec!["waiting".into()]
                } else {
                    vec!["invited".into(), "waiting".into(), "admitted".into(), "left".into()]
                };
                let next_st = if input.action == "admit" { "admitted" } else { "removed" };
                if tx.query_opt(UPDATE_TARGET_ADMISSION_SQL, &[&room_id, &target, &next_st, &allowed]).await.map_err(map_hiring_pg_error)?.is_none() {
                    return Err(conflict_err(Some("room_admission_changed"), ADMISSION_CHANGED_MSG));
                }
            }
            let next_epoch = room.epoch.saturating_add(1);
            let next_room_status = if input.action == "end" { "ended" } else { "live" };
            tx.execute(BUMP_ROOM_EPOCH_SQL, &[&room_id, &next_room_status]).await.map_err(map_hiring_pg_error)?;
            tx.execute(BUMP_ALL_ADMISSIONS_EPOCH_SQL, &[&room_id, &next_epoch]).await.map_err(map_hiring_pg_error)?;
            Ok(json!({ "epoch": next_epoch, "media": "not-configured" }))
        })
    })
}

/// 7. `GET /api/collaborations/rooms/:id/messages`
pub fn list_messages(pool: &PgRwPool, raw_actor_id: &str, raw_room_id: &str, epoch: i32) -> Result<Value, PgRwError> {
    let actor = require_non_empty_actor(raw_actor_id)?;
    let room_id = require_uuid(raw_room_id, "잘못된 요청이에요.")?;
    let expected = validate_epoch(epoch)?;
    HiringStore::tx(pool, move |tx| {
        Box::pin(async move {
            let (room, my_status, _) = scope_tx(tx, &actor, &room_id, None).await?;
            check_live(&room, Some(expected))?;
            let (admitted, is_host) = (my_status == "admitted", room.host_id == actor);
            let rows = tx.query(LIST_MESSAGES_SQL, &[&room_id, &expected, &admitted, &is_host, &actor, &room.host_id])
                .await.map_err(map_hiring_pg_error)?;
            let mut items = Vec::with_capacity(rows.len());
            for row in rows.iter().rev() {
                let name: Option<String> = row.try_get(2).map_err(decode_err)?;
                items.push(json!({
                    "id": row.try_get::<_, String>(0).map_err(decode_err)?,
                    "userId": row.try_get::<_, String>(1).map_err(decode_err)?,
                    "displayName": display_name(name.as_deref()),
                    "text": row.try_get::<_, String>(3).map_err(decode_err)?,
                    "createdAt": row.try_get::<_, String>(4).map_err(decode_err)?,
                }));
            }
            Ok(Value::Array(items))
        })
    })
}

/// 8. `POST /api/collaborations/rooms/:id/messages`
pub fn send_message(pool: &PgRwPool, raw_actor_id: &str, raw_room_id: &str, raw_input: &RoomMessageInput) -> Result<Value, PgRwError> {
    let actor = require_non_empty_actor(raw_actor_id)?;
    let room_id = require_uuid(raw_room_id, "잘못된 요청이에요.")?;
    let input = validate_message_input(raw_input)?;
    let msg_id = random_uuid_v4();
    HiringStore::tx(pool, move |tx| {
        Box::pin(async move {
            let (room, my_status, _) = scope_tx(tx, &actor, &room_id, None).await?;
            check_live(&room, Some(input.expected_epoch))?;
            if my_status != "admitted" && !(input.audience == "lobby" && my_status == "waiting") {
                return Err(PgRwError::Forbidden(MESSAGE_ADMIT_REQUIRED_MSG.to_string()));
            }
            let counts = tx.query_one(COUNT_ROOM_MESSAGES_SQL, &[&room_id, &actor]).await.map_err(map_hiring_pg_error)?;
            if counts.try_get::<_, i32>(0).map_err(decode_err)? >= MAX_MESSAGES_PER_MIN
                || counts.try_get::<_, i32>(1).map_err(decode_err)? >= MAX_MESSAGES_PER_ROOM
            {
                return Err(PgRwError::RateLimited(MESSAGE_LIMIT_MSG.to_string()));
            }
            tx.execute(INSERT_MESSAGE_SQL, &[&msg_id, &room_id, &actor, &room.epoch, &input.audience, &input.text])
                .await.map_err(map_hiring_pg_error)?;
            Ok(json!({ "id": msg_id }))
        })
    })
}

/// 9. `POST /api/collaborations/rooms/:id/media` (제공자 미구성 → 항상 `503`)
pub fn media(pool: &PgRwPool, raw_actor_id: &str, raw_room_id: &str, expected_epoch: i32) -> Result<Value, PgRwError> {
    let actor = require_non_empty_actor(raw_actor_id)?;
    let room_id = require_uuid(raw_room_id, "잘못된 요청이에요.")?;
    let expected = validate_epoch(expected_epoch)?;
    HiringStore::tx(pool, move |tx| {
        Box::pin(async move {
            let (room, _, _) = scope_tx(tx, &actor, &room_id, None).await?;
            check_live(&room, Some(expected))?;
            Err(media_not_configured_error())
        })
    })
}

#[cfg(test)]
mod tests {
    use super::super::assert_zero_ddl_and_placeholders;
    use super::*;

    const ALL_SQL: &[(&str, usize)] = &[
        (SELECT_ROOM_REF_SQL, 1), (LOCK_TEAM_SQL, 1), (SELECT_TEAM_ACTIVE_MEMBER_SQL, 2),
        (SELECT_TEAM_ACTIVE_HOST_SQL, 2), (SELECT_TEAM_ACTIVE_MEMBERS_SQL, 2),
        (SELECT_TEAM_READ_PRECHECK_SQL, 2), (SELECT_APPLICATION_SQL, 1),
        (SELECT_APPLICATION_POST_PRECHECK_SQL, 1), (SELECT_INTERVIEW_ELIGIBLE_SQL, 1),
        (ADVISORY_LOCK_ROOM_SCHEDULE_SQL, 1), (CHECK_SCHEDULE_WINDOW_SQL, 2),
        (CHECK_SCHEDULE_COLLISION_SQL, 3), (COUNT_DAILY_ROOMS_SQL, 1), (INSERT_ROOM_SQL, 8),
        (INSERT_ADMISSION_SQL, 3), (LOCK_ROOM_SQL, 1), (LOCK_ADMISSION_SQL, 2),
        (LIST_ROOMS_SQL, 1), (LIST_PARTICIPANTS_SQL, 4), (UPDATE_MY_ADMISSION_SQL, 4),
        (UPDATE_TARGET_ADMISSION_SQL, 4), (BUMP_ROOM_EPOCH_SQL, 2),
        (BUMP_ALL_ADMISSIONS_EPOCH_SQL, 2), (LIST_MESSAGES_SQL, 6),
        (COUNT_ROOM_MESSAGES_SQL, 2), (INSERT_MESSAGE_SQL, 6),
    ];

    #[test]
    fn rooms_sql_is_zero_ddl_and_excludes_selected_status() {
        for &(stmt, params) in ALL_SQL {
            assert_zero_ddl_and_placeholders(stmt, params);
            assert!(!stmt.contains("'selected'"), "must never admit 0092 'selected':\n{stmt}");
        }
        assert!(SELECT_INTERVIEW_ELIGIBLE_SQL.contains("IN ('submitted', 'shortlisted')"));
        assert!(LIST_ROOMS_SQL.contains("IN ('submitted', 'shortlisted')"));
        assert!(!SELECT_ROOM_REF_SQL.contains("FOR UPDATE"));
        assert!(LOCK_TEAM_SQL.contains("FOR UPDATE"));
        assert!(LOCK_ROOM_SQL.contains("FOR UPDATE"));
        assert!(LOCK_ADMISSION_SQL.contains("FOR UPDATE"));
    }

    #[test]
    fn interview_eligibility_caps_and_media_503_contract() {
        assert!(is_interview_eligible_status("submitted"));
        assert!(is_interview_eligible_status("shortlisted"));
        for denied in ["selected", "declined", "withdrawn", "accepted"] {
            assert!(!is_interview_eligible_status(denied), "{denied} must be excluded");
        }
        assert_eq!((MAX_ROOMS_PER_DAY, MAX_MESSAGES_PER_MIN, MAX_MESSAGES_PER_ROOM), (20, 20, 2_000));
        assert_eq!(media_not_configured_error(), PgRwError::Unavailable(MEDIA_NOT_CONFIGURED_MSG.to_string()));
    }

    #[test]
    fn room_input_validation_and_lock_sorting() {
        let app_id = "11111111-2222-4333-8444-555555555555".to_string();
        let team_id = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee".to_string();
        let ok = validate_create_room_input(&CreateRoomInput {
            title: "  면접 방  ".into(), kind: "interview".into(), application_id: Some(app_id.clone()),
            team_id: None, participant_ids: vec!["user-b".into()],
            starts_at: "2026-12-28T01:00:00Z".into(), ends_at: "2026-12-28T02:00:00Z".into(),
        }).unwrap();
        assert_eq!(ok.title, "면접 방");
        assert!(validate_create_room_input(&CreateRoomInput {
            title: "2인 면접 불가".into(), kind: "interview".into(), application_id: Some(app_id),
            team_id: None, participant_ids: vec!["user-b".into(), "user-c".into()],
            starts_at: "2026-12-28T01:00:00Z".into(), ends_at: "2026-12-28T02:00:00Z".into(),
        }).is_err());
        assert!(validate_create_room_input(&CreateRoomInput {
            title: "4시간 초과".into(), kind: "meeting".into(), application_id: None,
            team_id: Some(team_id), participant_ids: vec!["user-b".into()],
            starts_at: "2026-12-28T01:00:00Z".into(), ends_at: "2026-12-28T05:00:01Z".into(),
        }).is_err());
        assert_eq!(sort_unique_ids(["user-z", "user-a", "user-m", "user-a"]), vec!["user-a", "user-m", "user-z"]);
        assert!(validate_host_action_input(&HostActionInput { expected_epoch: 0, action: "end".into(), target_account_id: None }).is_err());
        assert!(validate_message_input(&RoomMessageInput { expected_epoch: 1, audience: "everyone".into(), text: "hi".into() }).is_err());
    }
}
