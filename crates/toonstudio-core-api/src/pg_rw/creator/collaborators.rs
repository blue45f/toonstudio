#![forbid(unsafe_code)]
//! `creator_work_collaborator` 및 `creator_work_collaboration_event` PostgreSQL 17 직접 R/W 저장소 (`0003`, `0004`).
//!
//! - 조회는 `with_client` + `IsolationLevel::RepeatableRead` 읽기 전용 스냅샷을 사용한다.
//! - 조인이 포함된 잠금 쿼리는 반드시 `FOR UPDATE OF work`를 명시한다.
//! - `invitationId`는 팀 멤버 목록 등 타인 노출 경로에는 투영하지 않고, 본인 초대함(`list_my_invitations`)에만 반환한다.

use serde_json::{json, Value};
use tokio_postgres::IsolationLevel;

use crate::crypto::random_uuid_v4;
use crate::pg_rw::creator::{
    begin_tx, clamp_limit, conflict_with_code, decode_err, finish_tx, map_creator_pg_error,
    normalize_id, require_active_user_for_share_tx, require_actor_id, FORBIDDEN_MSG,
    INVALID_INPUT_MSG, MAX_ID_UTF16_LEN, WORK_NOT_FOUND_MSG,
};
use crate::pg_rw::{PgRwError, PgRwPool};

pub const READ_ISOLATION_LEVEL: IsolationLevel = IsolationLevel::RepeatableRead;
const COLLAB_NOT_FOUND_MSG: &str = "협업 멤버 또는 초대를 찾을 수 없어요.";
const INVALID_INVITE_MSG: &str = "초대 상태가 일치하지 않거나 만료되었어요.";

pub(crate) const SELECT_WORK_ACCESS_RR_SQL: &str = r#"SELECT work."userId"::text, (work."deletedAt" IS NOT NULL), c."role"::text, c."status"::text FROM public."creator_work" AS work LEFT JOIN public."creator_work_collaborator" AS c ON c."workId" = work."id" AND c."userId" = $2::text WHERE work."id" = $1::text AND work."deletedAt" IS NULL LIMIT 1"#;
pub(crate) const LOCK_WORK_ACCESS_FOR_UPDATE_SQL: &str = r#"SELECT work."userId"::text, (work."deletedAt" IS NOT NULL), c."role"::text, c."status"::text FROM public."creator_work" AS work LEFT JOIN public."creator_work_collaborator" AS c ON c."workId" = work."id" AND c."userId" = $2::text WHERE work."id" = $1::text AND work."deletedAt" IS NULL LIMIT 1 FOR UPDATE OF work"#;

const LIST_COLLABORATORS_RR_SQL: &str = r#"SELECT c."workId"::text, c."userId"::text, c."role"::text, c."status"::text, c."invitedBy"::text, to_char((c."createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char((c."updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char((c."respondedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), u."name"::text, u."avatar"::text FROM public."creator_work_collaborator" AS c LEFT JOIN public."user" AS u ON u."id" = c."userId" WHERE c."workId" = $1::text ORDER BY c."createdAt" ASC, c."userId" ASC"#;
const LIST_COLLAB_EVENTS_RR_SQL: &str = r#"SELECT e."id"::text, e."workId"::text, e."actorUserId"::text, e."targetUserId"::text, e."action"::text, e."beforeState", e."afterState", e."sequence"::int8, to_char((e."createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), au."name"::text, tu."name"::text FROM public."creator_work_collaboration_event" AS e LEFT JOIN public."user" AS au ON au."id" = e."actorUserId" LEFT JOIN public."user" AS tu ON tu."id" = e."targetUserId" WHERE e."workId" = $1::text AND ($2::int8 <= 0 OR e."sequence" < $2::int8) ORDER BY e."sequence" DESC LIMIT $3::int8"#;
const SELECT_COLLABORATOR_FOR_UPDATE_SQL: &str = r#"SELECT "role"::text, "status"::text FROM public."creator_work_collaborator" WHERE "workId" = $1::text AND "userId" = $2::text LIMIT 1 FOR UPDATE"#;
const UPSERT_INVITE_COLLABORATOR_SQL: &str = r#"INSERT INTO public."creator_work_collaborator" ("workId", "userId", "role", "status", "invitationId", "invitedBy", "createdAt", "updatedAt", "respondedAt") VALUES ($1::text, $2::text, $3::text, 'pending', $4::text, $5::text, now(), now(), NULL) ON CONFLICT ("workId", "userId") DO UPDATE SET "role" = EXCLUDED."role", "status" = 'pending', "invitationId" = EXCLUDED."invitationId", "invitedBy" = EXCLUDED."invitedBy", "updatedAt" = now(), "respondedAt" = NULL WHERE public."creator_work_collaborator"."status" = 'declined' RETURNING "workId"::text, "userId"::text, "role"::text, "status"::text, to_char(("updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;
const RESPOND_INVITE_SQL: &str = r#"UPDATE public."creator_work_collaborator" SET "status" = $4::text, "respondedAt" = now(), "updatedAt" = now() WHERE "workId" = $1::text AND "userId" = $2::text AND "invitationId" = $3::text AND "status" = 'pending' RETURNING "role"::text, "status"::text, to_char(("respondedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;
const UPDATE_COLLABORATOR_ROLE_SQL: &str = r#"UPDATE public."creator_work_collaborator" SET "role" = $3::text, "updatedAt" = now() WHERE "workId" = $1::text AND "userId" = $2::text AND "status" IN ('pending', 'active') AND "role" <> $3::text RETURNING "role"::text, "status"::text, to_char(("updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;
const DELETE_COLLABORATOR_SQL: &str = r#"DELETE FROM public."creator_work_collaborator" WHERE "workId" = $1::text AND "userId" = $2::text AND "status" IN ('pending', 'active') RETURNING "role"::text, "status"::text"#;
const INSERT_COLLAB_EVENT_SQL: &str = r#"INSERT INTO public."creator_work_collaboration_event" ("id", "workId", "actorUserId", "targetUserId", "action", "beforeState", "afterState", "createdAt") VALUES ($1::text, $2::text, $3::text, $4::text, $5::text, $6::jsonb, $7::jsonb, now()) RETURNING "sequence"::int8, to_char(("createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;
// invitationId는 본인 초대함(list_my_invitations, WHERE c."userId" = $1) 수락/거절 계약에만 투영한다.
const LIST_MY_INVITATIONS_CLIENT_SQL: &str = r#"SELECT c."workId"::text, w."title"::text, u."name"::text, c."role"::text, c."status"::text, to_char((c."updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), c."invitationId"::text FROM public."creator_work_collaborator" AS c INNER JOIN public."creator_work" AS w ON w."id" = c."workId" INNER JOIN public."user" AS u ON u."id" = w."userId" WHERE c."userId" = $1::text AND c."status" = 'pending' AND w."deletedAt" IS NULL AND u."status" = 'active' AND u."deletedAt" IS NULL AND u."mergedIntoUserId" IS NULL ORDER BY c."updatedAt" DESC, c."workId" DESC LIMIT $2::int8"#;
const LIST_SHARED_WORKS_RR_SQL: &str = r#"SELECT w."id"::text, w."userId"::text, u."name"::text, w."title"::text, w."format"::text, c."role"::text, c."status"::text, to_char(date_trunc('milliseconds', COALESCE(w."updatedAt", w."createdAt", '1970-01-01 00:00:00'::timestamp)), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM public."creator_work" AS w INNER JOIN public."user" AS u ON u."id" = w."userId" LEFT JOIN public."creator_work_collaborator" AS c ON c."workId" = w."id" AND c."userId" = $1::text WHERE w."deletedAt" IS NULL AND (w."userId" = $1::text OR (u."status" = 'active' AND u."deletedAt" IS NULL AND u."mergedIntoUserId" IS NULL AND c."userId" = $1::text AND c."status" = 'active')) AND ($2::text = '' OR date_trunc('milliseconds', COALESCE(w."updatedAt", w."createdAt", '1970-01-01 00:00:00'::timestamp)) < NULLIF($2::text, '')::timestamp OR (date_trunc('milliseconds', COALESCE(w."updatedAt", w."createdAt", '1970-01-01 00:00:00'::timestamp)) = NULLIF($2::text, '')::timestamp AND w."id" < $3::text)) ORDER BY date_trunc('milliseconds', COALESCE(w."updatedAt", w."createdAt", '1970-01-01 00:00:00'::timestamp)) DESC, w."id" DESC LIMIT $4::int8"#;

pub fn is_valid_collaborator_role(raw: &str) -> bool {
    matches!(raw, "admin" | "editor" | "commenter" | "viewer")
}

pub(crate) fn can_manage_team(is_owner: bool, role: Option<&str>, status: Option<&str>) -> bool {
    is_owner || (status == Some("active") && role == Some("admin"))
}

pub(crate) fn can_edit_internal(is_owner: bool, role: Option<&str>, status: Option<&str>) -> bool {
    is_owner || (status == Some("active") && matches!(role, Some("admin" | "editor")))
}

pub(crate) fn can_comment(is_owner: bool, role: Option<&str>, status: Option<&str>) -> bool {
    is_owner || (status == Some("active") && matches!(role, Some("admin" | "editor" | "commenter")))
}

pub fn list_collaborators(pool: &PgRwPool, actor_id: &str, work_id: &str) -> Result<Value, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    let wid = normalize_id(work_id, MAX_ID_UTF16_LEN, WORK_NOT_FOUND_MSG)?;
    let use_timeout = pool.parsed_dsn().uses_transaction_pooler;
    pool.with_client(|mut client| async move {
        let tx = begin_tx(&mut client, Some(READ_ISOLATION_LEVEL), true, use_timeout).await?;
        let outcome = async {
            let Some(access) = tx.query_opt(SELECT_WORK_ACCESS_RR_SQL, &[&wid, &actor]).await.map_err(map_creator_pg_error)? else {
                return Err(PgRwError::NotFound(WORK_NOT_FOUND_MSG.to_string()));
            };
            let owner: String = access.try_get(0).map_err(decode_err)?;
            let status: Option<String> = access.try_get(3).map_err(decode_err)?;
            if owner != actor && status.as_deref() != Some("active") {
                return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string()));
            }
            let rows = tx.query(LIST_COLLABORATORS_RR_SQL, &[&wid]).await.map_err(map_creator_pg_error)?;
            let mut items = Vec::with_capacity(rows.len());
            for r in &rows {
                items.push(json!({
                    "workId": r.try_get::<_, String>(0).map_err(decode_err)?,
                    "userId": r.try_get::<_, String>(1).map_err(decode_err)?,
                    "role": r.try_get::<_, String>(2).map_err(decode_err)?,
                    "status": r.try_get::<_, String>(3).map_err(decode_err)?,
                    "invitedBy": r.try_get::<_, Option<String>>(4).map_err(decode_err)?,
                    "createdAt": r.try_get::<_, String>(5).map_err(decode_err)?,
                    "updatedAt": r.try_get::<_, String>(6).map_err(decode_err)?,
                    "respondedAt": r.try_get::<_, Option<String>>(7).map_err(decode_err)?,
                    "name": r.try_get::<_, Option<String>>(8).map_err(decode_err)?,
                    "avatar": r.try_get::<_, Option<String>>(9).map_err(decode_err)?,
                }));
            }
            Ok(json!({ "items": items }))
        }
        .await;
        finish_tx(tx, outcome).await
    })
}

pub fn list_collaboration_events(
    pool: &PgRwPool,
    actor_id: &str,
    work_id: &str,
    before_sequence: Option<i64>,
    limit: Option<i64>,
) -> Result<Value, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    let wid = normalize_id(work_id, MAX_ID_UTF16_LEN, WORK_NOT_FOUND_MSG)?;
    let cursor = before_sequence.unwrap_or(0).max(0);
    let lim = clamp_limit(limit, 30, 100);
    let use_timeout = pool.parsed_dsn().uses_transaction_pooler;
    pool.with_client(|mut client| async move {
        let tx = begin_tx(&mut client, Some(READ_ISOLATION_LEVEL), true, use_timeout).await?;
        let outcome = async {
            let Some(access) = tx.query_opt(SELECT_WORK_ACCESS_RR_SQL, &[&wid, &actor]).await.map_err(map_creator_pg_error)? else {
                return Err(PgRwError::NotFound(WORK_NOT_FOUND_MSG.to_string()));
            };
            let owner: String = access.try_get(0).map_err(decode_err)?;
            let role: Option<String> = access.try_get(2).map_err(decode_err)?;
            let status: Option<String> = access.try_get(3).map_err(decode_err)?;
            if !can_manage_team(owner == actor, role.as_deref(), status.as_deref()) {
                return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string()));
            }
            let rows = tx.query(LIST_COLLAB_EVENTS_RR_SQL, &[&wid, &cursor, &lim]).await.map_err(map_creator_pg_error)?;
            let mut items = Vec::with_capacity(rows.len());
            for r in &rows {
                items.push(json!({
                    "id": r.try_get::<_, String>(0).map_err(decode_err)?,
                    "workId": r.try_get::<_, String>(1).map_err(decode_err)?,
                    "actorUserId": r.try_get::<_, Option<String>>(2).map_err(decode_err)?,
                    "targetUserId": r.try_get::<_, Option<String>>(3).map_err(decode_err)?,
                    "action": r.try_get::<_, String>(4).map_err(decode_err)?,
                    "beforeState": r.try_get::<_, Option<Value>>(5).map_err(decode_err)?,
                    "afterState": r.try_get::<_, Option<Value>>(6).map_err(decode_err)?,
                    "sequence": r.try_get::<_, i64>(7).map_err(decode_err)?,
                    "createdAt": r.try_get::<_, String>(8).map_err(decode_err)?,
                    "actorName": r.try_get::<_, Option<String>>(9).map_err(decode_err)?,
                    "targetName": r.try_get::<_, Option<String>>(10).map_err(decode_err)?,
                }));
            }
            Ok(json!({ "items": items }))
        }
        .await;
        finish_tx(tx, outcome).await
    })
}

pub fn invite_collaborator(
    pool: &PgRwPool,
    actor_id: &str,
    work_id: &str,
    target_user_id: &str,
    role: &str,
) -> Result<Value, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    let wid = normalize_id(work_id, MAX_ID_UTF16_LEN, WORK_NOT_FOUND_MSG)?;
    let target = normalize_id(target_user_id, MAX_ID_UTF16_LEN, INVALID_INPUT_MSG)?;
    if !is_valid_collaborator_role(role) || actor == target {
        return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
    }
    let role_owned = role.to_string();
    let invitation_id = random_uuid_v4();
    let wid_inv = wid.clone();
    let res = pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let _ = require_active_user_for_share_tx(tx, &actor).await?;
            let Some(access) = tx.query_opt(LOCK_WORK_ACCESS_FOR_UPDATE_SQL, &[&wid, &actor]).await.map_err(map_creator_pg_error)? else {
                return Err(PgRwError::NotFound(WORK_NOT_FOUND_MSG.to_string()));
            };
            let owner: String = access.try_get(0).map_err(decode_err)?;
            let my_role: Option<String> = access.try_get(2).map_err(decode_err)?;
            let my_status: Option<String> = access.try_get(3).map_err(decode_err)?;
            if !can_manage_team(owner == actor, my_role.as_deref(), my_status.as_deref()) {
                return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string()));
            }
            if target == owner { return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string())); }
            let prev = tx.query_opt(SELECT_COLLABORATOR_FOR_UPDATE_SQL, &[&wid, &target]).await.map_err(map_creator_pg_error)?;
            let (action, before_state) = match prev {
                Some(r) => {
                    let prev_role: String = r.try_get(0).map_err(decode_err)?;
                    let prev_status: String = r.try_get(1).map_err(decode_err)?;
                    if prev_status != "declined" {
                        return Err(conflict_with_code("COLLAB_ALREADY_EXISTS", INVALID_INVITE_MSG));
                    }
                    ("reinvite", Some(json!({ "role": prev_role, "status": prev_status })))
                }
                None => ("invite", None),
            };
            let Some(row) = tx.query_opt(UPSERT_INVITE_COLLABORATOR_SQL, &[&wid, &target, &role_owned, &invitation_id, &actor]).await.map_err(map_creator_pg_error)? else {
                return Err(conflict_with_code("COLLAB_ALREADY_EXISTS", INVALID_INVITE_MSG));
            };
            let after_state = Some(json!({ "role": role_owned, "status": "pending" }));
            let ev_id = random_uuid_v4();
            let ev = tx.query_one(INSERT_COLLAB_EVENT_SQL, &[&ev_id, &wid, &actor, &target, &action, &before_state, &after_state]).await.map_err(map_creator_pg_error)?;
            Ok(json!({
                "workId": row.try_get::<_, String>(0).map_err(decode_err)?,
                "userId": row.try_get::<_, String>(1).map_err(decode_err)?,
                "role": row.try_get::<_, String>(2).map_err(decode_err)?,
                "status": row.try_get::<_, String>(3).map_err(decode_err)?,
                "updatedAt": row.try_get::<_, String>(4).map_err(decode_err)?,
                "eventSequence": ev.try_get::<_, i64>(0).map_err(decode_err)?,
            }))
        })
    });
    if res.is_ok() {
        crate::routes::studio_stroke_access::invalidate_work_access(&wid_inv);
    }
    res
}

pub fn respond_collaborator_invite(
    pool: &PgRwPool,
    actor_id: &str,
    work_id: &str,
    invitation_id: &str,
    accept: bool,
) -> Result<Value, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    let wid = normalize_id(work_id, MAX_ID_UTF16_LEN, WORK_NOT_FOUND_MSG)?;
    let inv = normalize_id(invitation_id, MAX_ID_UTF16_LEN, INVALID_INVITE_MSG)?;
    let (next_status, action) = if accept { ("active", "accept") } else { ("declined", "decline") };
    let wid_inv = wid.clone();
    let res = pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let _ = require_active_user_for_share_tx(tx, &actor).await?;
            if tx.query_opt(LOCK_WORK_ACCESS_FOR_UPDATE_SQL, &[&wid, &actor]).await.map_err(map_creator_pg_error)?.is_none() {
                return Err(PgRwError::NotFound(WORK_NOT_FOUND_MSG.to_string()));
            }
            let Some(row) = tx.query_opt(RESPOND_INVITE_SQL, &[&wid, &actor, &inv, &next_status]).await.map_err(map_creator_pg_error)? else {
                return Err(conflict_with_code("INVALID_INVITE", INVALID_INVITE_MSG));
            };
            let role: String = row.try_get(0).map_err(decode_err)?;
            let before = Some(json!({ "role": role, "status": "pending" }));
            let after = Some(json!({ "role": role, "status": next_status }));
            let ev_id = random_uuid_v4();
            tx.execute(INSERT_COLLAB_EVENT_SQL, &[&ev_id, &wid, &actor, &actor, &action, &before, &after]).await.map_err(map_creator_pg_error)?;
            Ok(json!({ "workId": wid, "userId": actor, "role": role, "status": next_status, "respondedAt": row.try_get::<_, String>(2).map_err(decode_err)? }))
        })
    });
    if res.is_ok() {
        crate::routes::studio_stroke_access::invalidate_work_access(&wid_inv);
    }
    res
}

pub fn change_collaborator_role(
    pool: &PgRwPool,
    actor_id: &str,
    work_id: &str,
    target_user_id: &str,
    next_role: &str,
) -> Result<Value, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    let wid = normalize_id(work_id, MAX_ID_UTF16_LEN, WORK_NOT_FOUND_MSG)?;
    let target = normalize_id(target_user_id, MAX_ID_UTF16_LEN, COLLAB_NOT_FOUND_MSG)?;
    if !is_valid_collaborator_role(next_role) { return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string())); }
    let role_owned = next_role.to_string();
    let wid_inv = wid.clone();
    let res = pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let _ = require_active_user_for_share_tx(tx, &actor).await?;
            let Some(access) = tx.query_opt(LOCK_WORK_ACCESS_FOR_UPDATE_SQL, &[&wid, &actor]).await.map_err(map_creator_pg_error)? else {
                return Err(PgRwError::NotFound(WORK_NOT_FOUND_MSG.to_string()));
            };
            let owner: String = access.try_get(0).map_err(decode_err)?;
            let my_role: Option<String> = access.try_get(2).map_err(decode_err)?;
            let my_status: Option<String> = access.try_get(3).map_err(decode_err)?;
            if !can_manage_team(owner == actor, my_role.as_deref(), my_status.as_deref()) {
                return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string()));
            }
            let Some(prev) = tx.query_opt(SELECT_COLLABORATOR_FOR_UPDATE_SQL, &[&wid, &target]).await.map_err(map_creator_pg_error)? else {
                return Err(PgRwError::NotFound(COLLAB_NOT_FOUND_MSG.to_string()));
            };
            let prev_role: String = prev.try_get(0).map_err(decode_err)?;
            let prev_status: String = prev.try_get(1).map_err(decode_err)?;
            let Some(row) = tx.query_opt(UPDATE_COLLABORATOR_ROLE_SQL, &[&wid, &target, &role_owned]).await.map_err(map_creator_pg_error)? else {
                return Err(conflict_with_code("ROLE_UNCHANGED", INVALID_INVITE_MSG));
            };
            let before = Some(json!({ "role": prev_role, "status": prev_status }));
            let after = Some(json!({ "role": role_owned, "status": prev_status }));
            let ev_id = random_uuid_v4();
            tx.execute(INSERT_COLLAB_EVENT_SQL, &[&ev_id, &wid, &actor, &target, &"role_change", &before, &after]).await.map_err(map_creator_pg_error)?;
            Ok(json!({
                "workId": wid, "userId": target,
                "role": row.try_get::<_, String>(0).map_err(decode_err)?,
                "status": row.try_get::<_, String>(1).map_err(decode_err)?,
                "updatedAt": row.try_get::<_, String>(2).map_err(decode_err)?,
            }))
        })
    });
    if res.is_ok() {
        crate::routes::studio_stroke_access::invalidate_work_access(&wid_inv);
    }
    res
}

pub fn remove_collaborator(
    pool: &PgRwPool,
    actor_id: &str,
    work_id: &str,
    target_user_id: &str,
) -> Result<Value, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    let wid = normalize_id(work_id, MAX_ID_UTF16_LEN, WORK_NOT_FOUND_MSG)?;
    let target = normalize_id(target_user_id, MAX_ID_UTF16_LEN, COLLAB_NOT_FOUND_MSG)?;
    let wid_inv = wid.clone();
    let res = pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let _ = require_active_user_for_share_tx(tx, &actor).await?;
            let Some(access) = tx.query_opt(LOCK_WORK_ACCESS_FOR_UPDATE_SQL, &[&wid, &actor]).await.map_err(map_creator_pg_error)? else {
                return Err(PgRwError::NotFound(WORK_NOT_FOUND_MSG.to_string()));
            };
            let owner: String = access.try_get(0).map_err(decode_err)?;
            let my_role: Option<String> = access.try_get(2).map_err(decode_err)?;
            let my_status: Option<String> = access.try_get(3).map_err(decode_err)?;
            if !can_manage_team(owner == actor, my_role.as_deref(), my_status.as_deref()) {
                return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string()));
            }
            let Some(deleted) = tx.query_opt(DELETE_COLLABORATOR_SQL, &[&wid, &target]).await.map_err(map_creator_pg_error)? else {
                return Err(PgRwError::NotFound(COLLAB_NOT_FOUND_MSG.to_string()));
            };
            let before = Some(json!({
                "role": deleted.try_get::<_, String>(0).map_err(decode_err)?,
                "status": deleted.try_get::<_, String>(1).map_err(decode_err)?,
            }));
            let ev_id = random_uuid_v4();
            tx.execute(INSERT_COLLAB_EVENT_SQL, &[&ev_id, &wid, &actor, &target, &"remove", &before, &Option::<Value>::None]).await.map_err(map_creator_pg_error)?;
            Ok(json!({ "workId": wid, "userId": target, "removed": true }))
        })
    });
    if res.is_ok() {
        crate::routes::studio_stroke_access::invalidate_work_access(&wid_inv);
    }
    res
}

fn decode_shared_works_cursor(cursor: &str) -> Result<(String, String), PgRwError> {
    if cursor.is_empty() || cursor.len() > 512 {
        return Err(PgRwError::BadRequest("커서 형식이 올바르지 않아요.".to_string()));
    }
    let decoded = crate::crypto::base64url_decode(cursor)
        .ok_or_else(|| PgRwError::BadRequest("커서 형식이 올바르지 않아요.".to_string()))?;
    let val: Value = serde_json::from_slice(&decoded)
        .map_err(|_| PgRwError::BadRequest("커서 형식이 올바르지 않아요.".to_string()))?;
    let Some(obj) = val.as_object() else {
        return Err(PgRwError::BadRequest("커서 형식이 올바르지 않아요.".to_string()));
    };
    if obj.len() != 3 || obj.get("v").and_then(Value::as_i64) != Some(1) {
        return Err(PgRwError::BadRequest("커서 형식이 올바르지 않아요.".to_string()));
    }
    let sort_at = obj
        .get("sortAt")
        .and_then(Value::as_str)
        .filter(|s| crate::crypto::parse_iso8601_ms(s).is_some())
        .ok_or_else(|| PgRwError::BadRequest("커서 시각이 올바르지 않아요.".to_string()))?;
    let work_id = obj
        .get("workId")
        .and_then(Value::as_str)
        .filter(|s| !s.trim().is_empty() && s.len() <= MAX_ID_UTF16_LEN)
        .ok_or_else(|| PgRwError::BadRequest("커서 작품 식별자가 올바르지 않아요.".to_string()))?;
    // naive UTC timestamp 비교를 위해 끝의 Z만 제거한 ISO 문자열을 SQL로 전달한다.
    let naive_iso = sort_at.strip_suffix('Z').unwrap_or(sort_at).to_string();
    Ok((naive_iso, work_id.to_string()))
}

pub fn list_my_invitations(
    pool: &PgRwPool,
    actor_id: &str,
    limit: Option<i64>,
) -> Result<Value, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    let lim = clamp_limit(limit, 20, 50);
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let rows = client
                .query(LIST_MY_INVITATIONS_CLIENT_SQL, &[&actor, &lim])
                .await
                .map_err(map_creator_pg_error)?;
            let mut items = Vec::with_capacity(rows.len());
            for r in &rows {
                let owner_name: Option<String> = r.try_get(2).map_err(decode_err)?;
                items.push(json!({
                    "workId": r.try_get::<_, String>(0).map_err(decode_err)?,
                    "workTitle": r.try_get::<_, String>(1).map_err(decode_err)?,
                    "owner": {
                        "name": owner_name.filter(|s| !s.trim().is_empty()).unwrap_or_else(|| "작품 소유자".to_string()),
                    },
                    "role": r.try_get::<_, String>(3).map_err(decode_err)?,
                    "status": r.try_get::<_, String>(4).map_err(decode_err)?,
                    "invitedAt": r.try_get::<_, String>(5).map_err(decode_err)?,
                    "invitationId": r.try_get::<_, String>(6).map_err(decode_err)?,
                }));
            }
            Ok(Value::Array(items))
        })
    })
}

pub fn list_shared_works(
    pool: &PgRwPool,
    actor_id: &str,
    limit: Option<i64>,
    cursor: Option<&str>,
) -> Result<Value, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    let lim = clamp_limit(limit, 20, 50);
    let fetch_lim = lim + 1;
    let (cursor_ts, cursor_wid) = match cursor.map(str::trim).filter(|s| !s.is_empty()) {
        Some(raw) => decode_shared_works_cursor(raw)?,
        None => (String::new(), String::new()),
    };
    let use_timeout = pool.parsed_dsn().uses_transaction_pooler;
    pool.with_client(|mut client| async move {
        let tx = begin_tx(&mut client, Some(READ_ISOLATION_LEVEL), true, use_timeout).await?;
        let outcome = async {
            let rows = tx
                .query(LIST_SHARED_WORKS_RR_SQL, &[&actor, &cursor_ts, &cursor_wid, &fetch_lim])
                .await
                .map_err(map_creator_pg_error)?;
            let has_more = (rows.len() as i64) > lim;
            let mut items = Vec::with_capacity(rows.len().min(lim as usize));
            let mut last_key: Option<(String, String)> = None;
            for r in rows.iter().take(lim as usize) {
                let wid: String = r.try_get(0).map_err(decode_err)?;
                let owner_id: String = r.try_get(1).map_err(decode_err)?;
                let owner_name: Option<String> = r.try_get(2).map_err(decode_err)?;
                let title: String = r.try_get(3).map_err(decode_err)?;
                let format: String = r.try_get(4).map_err(decode_err)?;
                let role_opt: Option<String> = r.try_get(5).map_err(decode_err)?;
                let status_opt: Option<String> = r.try_get(6).map_err(decode_err)?;
                let updated_at: String = r.try_get(7).map_err(decode_err)?;
                let is_owner = owner_id == actor;
                let role = if is_owner {
                    "owner"
                } else {
                    match role_opt.as_deref() {
                        Some("admin") => "admin",
                        Some("editor") => "editor",
                        Some("commenter") => "commenter",
                        _ => "viewer",
                    }
                };
                last_key = Some((updated_at.clone(), wid.clone()));
                items.push(json!({
                    "workId": wid,
                    "title": title,
                    "format": format,
                    "owner": {
                        "name": owner_name.filter(|s| !s.trim().is_empty()).unwrap_or_else(|| "작품 소유자".to_string()),
                    },
                    "role": role,
                    "status": "active",
                    "capabilities": {
                        "view": true,
                        "comment": can_comment(is_owner, role_opt.as_deref(), status_opt.as_deref()),
                        "edit": can_edit_internal(is_owner, role_opt.as_deref(), status_opt.as_deref()),
                        "manageMembers": can_manage_team(is_owner, role_opt.as_deref(), status_opt.as_deref()),
                    },
                    "updatedAt": updated_at,
                }));
            }
            let next_cursor = if has_more {
                last_key.map(|(sort_at, work_id)| {
                    let payload = json!({ "v": 1, "sortAt": sort_at, "workId": work_id });
                    crate::crypto::base64url_encode(payload.to_string().as_bytes())
                })
            } else {
                None
            };
            Ok(json!({ "items": items, "nextCursor": next_cursor }))
        }
        .await;
        finish_tx(tx, outcome).await
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::pg_rw::creator::{
        assert_lock_free_read_sql, assert_no_bare_for_update_on_join, assert_no_runtime_ddl,
        assert_no_secret_or_object_path_projection,
        assert_no_secret_or_object_path_projection_allow_personal_invitation_id,
        assert_sequential_placeholders, assert_tz_utc_to_char,
    };

    const ALL_SQL: [(&str, usize); 12] = [
        (SELECT_WORK_ACCESS_RR_SQL, 2),
        (LOCK_WORK_ACCESS_FOR_UPDATE_SQL, 2),
        (LIST_COLLABORATORS_RR_SQL, 1),
        (LIST_COLLAB_EVENTS_RR_SQL, 3),
        (SELECT_COLLABORATOR_FOR_UPDATE_SQL, 2),
        (UPSERT_INVITE_COLLABORATOR_SQL, 5),
        (RESPOND_INVITE_SQL, 4),
        (UPDATE_COLLABORATOR_ROLE_SQL, 3),
        (DELETE_COLLABORATOR_SQL, 2),
        (INSERT_COLLAB_EVENT_SQL, 7),
        (LIST_MY_INVITATIONS_CLIENT_SQL, 2),
        (LIST_SHARED_WORKS_RR_SQL, 4),
    ];

    #[test]
    fn enforces_zero_ddl_repeatable_read_and_for_update_of_work() {
        assert!(matches!(READ_ISOLATION_LEVEL, IsolationLevel::RepeatableRead));
        for (sql, count) in ALL_SQL {
            assert_no_runtime_ddl(sql);
            assert_no_bare_for_update_on_join(sql);
            if sql == LIST_MY_INVITATIONS_CLIENT_SQL {
                assert_no_secret_or_object_path_projection_allow_personal_invitation_id(sql);
                assert!(sql.contains(r#"c."invitationId"::text"#));
                assert!(sql.contains(r#"WHERE c."userId" = $1::text AND c."status" = 'pending'"#));
            } else {
                assert_no_secret_or_object_path_projection(sql);
            }
            assert_sequential_placeholders(sql, count);
        }
        for sql in [
            SELECT_WORK_ACCESS_RR_SQL, LIST_COLLABORATORS_RR_SQL, LIST_COLLAB_EVENTS_RR_SQL,
            LIST_MY_INVITATIONS_CLIENT_SQL, LIST_SHARED_WORKS_RR_SQL,
        ] {
            assert_lock_free_read_sql(sql);
        }
        assert!(LOCK_WORK_ACCESS_FOR_UPDATE_SQL.contains("FOR UPDATE OF work"));
        assert_tz_utc_to_char(LIST_COLLABORATORS_RR_SQL, r#"c."updatedAt""#);
        assert_tz_utc_to_char(LIST_MY_INVITATIONS_CLIENT_SQL, r#"c."updatedAt""#);
        assert!(LIST_SHARED_WORKS_RR_SQL.contains(r#"w."deletedAt" IS NULL"#));
    }
}
