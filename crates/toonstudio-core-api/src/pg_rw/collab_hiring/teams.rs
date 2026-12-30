#![forbid(unsafe_code)]
//! 창작자 협업 팀·초대·그룹(`creator_hiring_team`, `creator_hiring_team_member`,
//! `creator_hiring_group`, `creator_hiring_group_member`) PostgreSQL 17 직접 읽기/쓰기 쿼리.
//! `0078_creator_hiring_workspace.sql` 기준, 런타임 자동 DDL 없음.
//! 모든 팀 트랜잭션은 `SET LOCAL lock_timeout = '3s'`, `creator_hiring_require_ready()`,
//! `"user" FOR SHARE`를 순서대로 수행하므로 `with_rw_tx`를 사용한다.

use std::collections::HashSet;

use serde_json::{json, Value};
use tokio_postgres::Row;

use crate::crypto::random_uuid_v4;
use crate::pg_rw::{PgRwClient, PgRwError, PgRwPool};
use crate::pg_tls::redact_pg_error_text;

pub const MAX_OWNED_TEAMS: i32 = 20;
pub const MAX_TEAM_MEMBERS: i32 = 200;
pub const MAX_TEAM_GROUPS: i32 = 50;
pub const MAX_TEAM_NAME_UTF16: usize = 100;
pub const MAX_GROUP_NAME_UTF16: usize = 80;
pub const MAX_ACCOUNT_ID_UTF16: usize = 128;
pub const MAX_REVISION: i32 = 2_147_483_646;

pub const ERR_CODE_TEAM_CONFLICT: &str = "team_conflict";
pub const ERR_CODE_SELF_INVITE: &str = "team_self_invite";
pub const ERR_CODE_INVITE_EXISTS: &str = "team_invite_exists";
pub const ERR_CODE_INVITE_MISSING: &str = "team_invite_missing";
pub const ERR_CODE_OWNER_PROTECTED: &str = "team_owner_protected";
pub const ERR_CODE_GROUP_DUPLICATE: &str = "team_group_duplicate";
pub const ERR_CODE_RESOURCE_IN_USE: &str = "RESOURCE_IN_USE";
pub const ERR_CODE_DUPLICATE_CONFLICT: &str = "DUPLICATE_CONFLICT";
pub const ERR_CODE_CONSTRAINT_VIOLATION: &str = "CONSTRAINT_VIOLATION";
pub const ERR_CODE_CONCURRENT_MODIFICATION: &str = "CONCURRENT_MODIFICATION";

const BAD_INPUT_MSG: &str = "입력 항목의 형식과 길이를 확인해 주세요.";
const UNAUTHORIZED_USER_MSG: &str = "사용 가능한 계정으로 로그인해 주세요.";
const UNAVAILABLE_STORE_MSG: &str = "저장소 응답을 확인하지 못했어요. 완료로 처리하지 않았어요.";
const TEAM_NOT_FOUND_MSG: &str = "참여 중인 팀을 찾을 수 없어요.";
const TEAM_MISSING_MSG: &str = "팀을 찾을 수 없어요.";
const TEAM_OWNER_ONLY_MSG: &str = "팀 소유자만 관리할 수 있어요.";
const TEAM_CONFLICT_MSG: &str = "팀 정보가 변경되었어요.";
const SELF_INVITE_MSG: &str = "자신을 초대할 수 없어요.";
const INVITE_BLOCKED_MSG: &str = "이 계정을 초대할 수 없어요.";
const ACCEPT_BLOCKED_MSG: &str = "이 초대를 수락할 수 없어요.";
const INVITE_EXISTS_MSG: &str = "이미 참여 중이거나 유효한 초대가 있어요.";
const INVITE_MISSING_MSG: &str = "내 초대가 없거나 만료·변경되었어요.";
const OWNER_PROTECTED_MSG: &str = "마지막 팀 소유자는 탈퇴하거나 제거할 수 없어요.";
const MEMBER_NOT_FOUND_MSG: &str = "팀 구성원을 찾을 수 없어요.";
const GROUP_MEMBER_FORBIDDEN_MSG: &str = "현재 팀의 참여 중인 구성원만 그룹에 넣을 수 있어요.";
const GROUP_DUPLICATE_MSG: &str = "같은 이름의 그룹이 있어요.";
const GROUP_NOT_FOUND_MSG: &str = "팀의 그룹을 찾을 수 없어요.";
const TEAM_LIMIT_MSG: &str = "직접 만든 팀은 최대 20개까지 보관할 수 있어요.";
const MEMBER_LIMIT_MSG: &str = "팀의 구성원·대기 초대는 최대 200명이에요.";
const GROUP_LIMIT_MSG: &str = "팀당 그룹은 최대 50개예요.";
const CONCURRENT_MSG: &str = "요청이 동시에 처리되었어요. 새로 불러온 뒤 다시 시도해 주세요.";

const SET_LOCK_TIMEOUT_SQL: &str = "SET LOCAL lock_timeout = '3s'";
const REQUIRE_HIRING_READY_SQL: &str = "SELECT creator_hiring_require_ready()";
const LOCK_ACTIVE_USER_SQL: &str = r#"SELECT id FROM "user" WHERE id = $1::text AND status = 'active' FOR SHARE"#;
const LOCK_TEAM_OWNER_ADVISORY_SQL: &str = r#"SELECT pg_advisory_xact_lock(hashtextextended('hiring-teams:' || $1::text, 0))"#;
const LOCK_TEAM_FOR_UPDATE_SQL: &str = r#"SELECT id, owner_id, revision FROM creator_hiring_team WHERE id = $1::text FOR UPDATE"#;
const CHECK_ACTIVE_TEAM_MEMBER_SQL: &str = r#"SELECT user_id FROM creator_hiring_team_member WHERE team_id = $1::text AND user_id = $2::text AND status = 'active'"#;
const CHECK_BLOCK_PAIR_SQL: &str = r#"SELECT 1 FROM member_message_block WHERE ("blockerId" = $1::text AND "blockedUserId" = $2::text) OR ("blockerId" = $2::text AND "blockedUserId" = $1::text) LIMIT 1"#;
const LIST_TEAMS_SQL: &str = r#"SELECT t.id, t.name, t.owner_id, t.revision, (SELECT count(*)::int4 FROM creator_hiring_team_member x WHERE x.team_id = t.id AND x.status = 'active') AS member_count FROM creator_hiring_team t JOIN creator_hiring_team_member m ON m.team_id = t.id WHERE m.user_id = $1::text AND m.status = 'active' ORDER BY t.created_at DESC LIMIT 100"#;
const COUNT_OWNED_TEAMS_SQL: &str = r#"SELECT count(*)::int4 FROM creator_hiring_team WHERE owner_id = $1::text"#;
const INSERT_TEAM_SQL: &str = r#"INSERT INTO creator_hiring_team(id, name, owner_id) VALUES ($1::text, $2::text, $3::text)"#;
const INSERT_ACTIVE_MEMBER_SQL: &str = r#"INSERT INTO creator_hiring_team_member(team_id, user_id, status) VALUES ($1::text, $2::text, 'active')"#;
const RENAME_TEAM_SQL: &str = r#"UPDATE creator_hiring_team SET name = $2::text, revision = revision + 1 WHERE id = $1::text AND revision = $3::int4 RETURNING id"#;
const LIST_MEMBERS_SQL: &str = r#"SELECT m.user_id, u.name, m.status, CASE WHEN m.invite_expires_at IS NULL THEN NULL ELSE to_char((m.invite_expires_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END AS invite_expires_at FROM creator_hiring_team_member m JOIN "user" u ON u.id = m.user_id WHERE m.team_id = $1::text AND m.status <> 'left' ORDER BY m.user_id LIMIT 200"#;
const COUNT_LIVE_MEMBERS_SQL: &str = r#"SELECT count(*)::int4 FROM creator_hiring_team_member WHERE team_id = $1::text AND (status = 'active' OR (status = 'invited' AND invite_expires_at > clock_timestamp()))"#;
const UPSERT_INVITATION_SQL: &str = r#"INSERT INTO creator_hiring_team_member(team_id, user_id, status, invite_expires_at) VALUES ($1::text, $2::text, 'invited', clock_timestamp() + interval '7 days') ON CONFLICT (team_id, user_id) DO UPDATE SET status = 'invited', invite_expires_at = EXCLUDED.invite_expires_at, invite_revision = creator_hiring_team_member.invite_revision + 1 WHERE creator_hiring_team_member.status = 'left' OR (creator_hiring_team_member.status = 'invited' AND COALESCE(creator_hiring_team_member.invite_expires_at <= clock_timestamp(), true)) RETURNING team_id"#;
const LIST_INVITATIONS_SQL: &str = r#"SELECT m.team_id, t.name, to_char((m.invite_expires_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS invite_expires_at, m.invite_revision FROM creator_hiring_team_member m JOIN creator_hiring_team t ON t.id = m.team_id JOIN "user" u ON u.id = t.owner_id AND u.status = 'active' WHERE m.user_id = $1::text AND m.status = 'invited' AND m.invite_expires_at > clock_timestamp() AND NOT EXISTS (SELECT 1 FROM member_message_block b WHERE (b."blockerId" = $1::text AND b."blockedUserId" = t.owner_id) OR (b."blockerId" = t.owner_id AND b."blockedUserId" = $1::text)) ORDER BY m.invite_expires_at LIMIT 100"#;
const RESPOND_INVITATION_SQL: &str = r#"UPDATE creator_hiring_team_member SET status = $3::text, invite_expires_at = NULL WHERE team_id = $1::text AND user_id = $2::text AND status = 'invited' AND invite_revision = $4::int4 AND invite_expires_at > clock_timestamp() RETURNING user_id"#;
const REMOVE_MEMBER_SQL: &str = r#"UPDATE creator_hiring_team_member SET status = 'left', invite_expires_at = NULL, invite_revision = invite_revision + 1 WHERE team_id = $1::text AND user_id = $2::text AND status <> 'left' RETURNING user_id"#;
const DELETE_MEMBER_FROM_GROUPS_SQL: &str = r#"DELETE FROM creator_hiring_group_member WHERE team_id = $1::text AND user_id = $2::text"#;
const LIST_GROUPS_SQL: &str = r#"SELECT g.id, g.name, COALESCE(array_agg(m.user_id ORDER BY m.user_id) FILTER (WHERE m.user_id IS NOT NULL), ARRAY[]::text[]) AS member_ids FROM creator_hiring_group g LEFT JOIN creator_hiring_group_member m ON m.group_id = g.id WHERE g.team_id = $1::text GROUP BY g.id ORDER BY g.name LIMIT 50"#;
const COUNT_ACTIVE_MEMBERS_IN_LIST_SQL: &str = r#"SELECT count(*)::int4 FROM creator_hiring_team_member WHERE team_id = $1::text AND status = 'active' AND user_id = ANY($2::text[])"#;
const FIND_DUPLICATE_GROUP_SQL: &str = r#"SELECT id FROM creator_hiring_group WHERE team_id = $1::text AND name = $2::text AND id <> $3::text LIMIT 1"#;
const UPDATE_GROUP_NAME_SQL: &str = r#"UPDATE creator_hiring_group SET name = $3::text WHERE id = $1::text AND team_id = $2::text RETURNING id"#;
const COUNT_TEAM_GROUPS_SQL: &str = r#"SELECT count(*)::int4 FROM creator_hiring_group WHERE team_id = $1::text"#;
const INSERT_GROUP_SQL: &str = r#"INSERT INTO creator_hiring_group(id, team_id, name) VALUES ($1::text, $2::text, $3::text)"#;
const DELETE_GROUP_MEMBERS_SQL: &str = r#"DELETE FROM creator_hiring_group_member WHERE group_id = $1::text AND team_id = $2::text"#;
const INSERT_GROUP_MEMBER_SQL: &str = r#"INSERT INTO creator_hiring_group_member(group_id, team_id, user_id) VALUES ($1::text, $2::text, $3::text)"#;
const DELETE_GROUP_SQL: &str = r#"DELETE FROM creator_hiring_group WHERE id = $1::text AND team_id = $2::text RETURNING id"#;

struct LockedTeam { owner_id: String, revision: i32 }

fn conflict(code: &str, message: &str) -> PgRwError {
    PgRwError::Conflict { code: Some(code.to_string()), message: message.to_string(), details: None }
}
fn bad_input() -> PgRwError { PgRwError::BadRequest(BAD_INPUT_MSG.into()) }
fn decode_err(err: tokio_postgres::Error) -> PgRwError {
    PgRwError::Unavailable(redact_pg_error_text(&format!("row decode error: {err}"), ""))
}
fn map_pg_sqlstate(code: &str, redacted_msg: String) -> PgRwError {
    match code {
        "23503" => conflict(ERR_CODE_RESOURCE_IN_USE, CONCURRENT_MSG),
        "23505" => conflict(ERR_CODE_DUPLICATE_CONFLICT, CONCURRENT_MSG),
        "23514" => conflict(ERR_CODE_CONSTRAINT_VIOLATION, CONCURRENT_MSG),
        "40P01" | "40001" | "55P03" => conflict(ERR_CODE_CONCURRENT_MODIFICATION, CONCURRENT_MSG),
        "22P02" | "22P05" | "22021" => bad_input(),
        _ => PgRwError::Unavailable(redacted_msg),
    }
}
fn map_pg_error(err: tokio_postgres::Error) -> PgRwError {
    let redacted = redact_pg_error_text(&err.to_string(), "");
    match err.as_db_error() {
        Some(db_err) => map_pg_sqlstate(db_err.code().code(), redacted),
        None => PgRwError::Unavailable(redacted),
    }
}
fn is_valid_uuid(raw: &str) -> bool {
    let b = raw.as_bytes();
    b.len() == 36 && b.iter().enumerate().all(|(i, &c)| if matches!(i, 8 | 13 | 18 | 23) { c == b'-' } else { c.is_ascii_hexdigit() })
}
fn validate_uuid(raw: &str) -> Result<String, PgRwError> {
    if is_valid_uuid(raw) { Ok(raw.to_string()) } else { Err(bad_input()) }
}
fn validate_account_id(raw: &str) -> Result<String, PgRwError> {
    let len = raw.encode_utf16().count();
    if len == 0 || len > MAX_ACCOUNT_ID_UTF16 || raw.contains('\0') { Err(bad_input()) } else { Ok(raw.to_string()) }
}
fn require_actor(raw: &str) -> Result<String, PgRwError> {
    if raw.is_empty() || raw.contains('\0') || raw.encode_utf16().count() > MAX_ACCOUNT_ID_UTF16 {
        Err(PgRwError::Unauthorized(UNAUTHORIZED_USER_MSG.into()))
    } else { Ok(raw.to_string()) }
}
fn validate_trimmed_text(raw: &str, max_utf16: usize) -> Result<String, PgRwError> {
    let trimmed = raw.trim();
    let len = trimmed.encode_utf16().count();
    if len == 0 || len > max_utf16 || !trimmed.chars().all(|c| (c as u32) >= 32 || matches!(c, '\t' | '\n' | '\r')) {
        return Err(bad_input());
    }
    Ok(trimmed.to_string())
}
fn validate_revision(rev: i32) -> Result<i32, PgRwError> {
    if (0..=MAX_REVISION).contains(&rev) { Ok(rev) } else { Err(bad_input()) }
}
fn validate_group_members(raw_ids: &[String]) -> Result<Vec<String>, PgRwError> {
    if raw_ids.len() > MAX_TEAM_MEMBERS as usize { return Err(bad_input()); }
    let mut seen = HashSet::with_capacity(raw_ids.len());
    let mut out = Vec::with_capacity(raw_ids.len());
    for raw in raw_ids {
        let id = validate_account_id(raw)?;
        if !seen.insert(id.clone()) { return Err(bad_input()); }
        out.push(id);
    }
    out.sort();
    Ok(out)
}
fn display_name(name: Option<&str>) -> &str { name.filter(|s| !s.is_empty()).unwrap_or("창작자") }

async fn prepare_hiring_tx(client: &PgRwClient<'_>) -> Result<(), PgRwError> {
    client.execute(SET_LOCK_TIMEOUT_SQL, &[]).await.map_err(|_| PgRwError::Unavailable(UNAVAILABLE_STORE_MSG.into()))?;
    client.query_opt(REQUIRE_HIRING_READY_SQL, &[]).await.map_err(|_| PgRwError::Unavailable(UNAVAILABLE_STORE_MSG.into()))?;
    Ok(())
}
async fn lock_active_user(client: &PgRwClient<'_>, user_id: &str) -> Result<(), PgRwError> {
    if client.query_opt(LOCK_ACTIVE_USER_SQL, &[&user_id]).await.map_err(map_pg_error)?.is_none() {
        return Err(PgRwError::Unauthorized(UNAUTHORIZED_USER_MSG.into()));
    }
    Ok(())
}
async fn lock_team(client: &PgRwClient<'_>, actor: &str, team_id: &str, owner_only: bool) -> Result<LockedTeam, PgRwError> {
    let Some(row) = client.query_opt(LOCK_TEAM_FOR_UPDATE_SQL, &[&team_id]).await.map_err(map_pg_error)? else {
        return Err(PgRwError::NotFound(TEAM_NOT_FOUND_MSG.into()));
    };
    let owner_id: String = row.try_get(1).map_err(decode_err)?;
    let revision: i32 = row.try_get(2).map_err(decode_err)?;
    if client.query_opt(CHECK_ACTIVE_TEAM_MEMBER_SQL, &[&team_id, &actor]).await.map_err(map_pg_error)?.is_none() {
        return Err(PgRwError::NotFound(TEAM_NOT_FOUND_MSG.into()));
    }
    if owner_only && owner_id != actor {
        return Err(PgRwError::Forbidden(TEAM_OWNER_ONLY_MSG.into()));
    }
    Ok(LockedTeam { owner_id, revision })
}
async fn is_blocked(client: &PgRwClient<'_>, a: &str, b: &str) -> Result<bool, PgRwError> {
    Ok(client.query_opt(CHECK_BLOCK_PAIR_SQL, &[&a, &b]).await.map_err(map_pg_error)?.is_some())
}
fn decode_team_row(row: &Row, actor: &str) -> Result<Value, PgRwError> {
    let owner_id: String = row.try_get(2).map_err(decode_err)?;
    Ok(json!({
        "id": row.try_get::<_, String>(0).map_err(decode_err)?,
        "name": row.try_get::<_, String>(1).map_err(decode_err)?,
        "ownerId": owner_id,
        "revision": row.try_get::<_, i32>(3).map_err(decode_err)?,
        "myRole": if owner_id == actor { "owner" } else { "member" },
        "memberCount": row.try_get::<_, i32>(4).map_err(decode_err)?,
    }))
}

pub fn list_teams(pool: &PgRwPool, actor_id: &str) -> Result<Value, PgRwError> {
    let actor = require_actor(actor_id)?;
    pool.with_rw_tx(move |tx| Box::pin(async move {
        let client = PgRwClient::Tx(tx);
        prepare_hiring_tx(&client).await?;
        lock_active_user(&client, &actor).await?;
        let rows = client.query(LIST_TEAMS_SQL, &[&actor]).await.map_err(map_pg_error)?;
        let mut items = Vec::with_capacity(rows.len());
        for row in &rows { items.push(decode_team_row(row, &actor)?); }
        Ok(Value::Array(items))
    }))
}

pub fn create_team(pool: &PgRwPool, actor_id: &str, name: &str) -> Result<Value, PgRwError> {
    let actor = require_actor(actor_id)?;
    let clean_name = validate_trimmed_text(name, MAX_TEAM_NAME_UTF16)?;
    pool.with_rw_tx(move |tx| Box::pin(async move {
        let client = PgRwClient::Tx(tx);
        prepare_hiring_tx(&client).await?;
        lock_active_user(&client, &actor).await?;
        client.query_opt(LOCK_TEAM_OWNER_ADVISORY_SQL, &[&actor]).await.map_err(map_pg_error)?;
        let count: i32 = client.query_opt(COUNT_OWNED_TEAMS_SQL, &[&actor]).await.map_err(map_pg_error)?
            .ok_or_else(|| PgRwError::Unavailable(UNAVAILABLE_STORE_MSG.into()))?
            .try_get(0).map_err(decode_err)?;
        if count >= MAX_OWNED_TEAMS { return Err(PgRwError::RateLimited(TEAM_LIMIT_MSG.into())); }
        let id = random_uuid_v4();
        client.execute(INSERT_TEAM_SQL, &[&id, &clean_name, &actor]).await.map_err(map_pg_error)?;
        client.execute(INSERT_ACTIVE_MEMBER_SQL, &[&id, &actor]).await.map_err(map_pg_error)?;
        Ok(json!({ "id": id }))
    }))
}

pub fn rename_team(pool: &PgRwPool, actor_id: &str, team_id: &str, name: &str, expected_revision: i32) -> Result<Value, PgRwError> {
    let actor = require_actor(actor_id)?;
    let tid = validate_uuid(team_id)?;
    let clean_name = validate_trimmed_text(name, MAX_TEAM_NAME_UTF16)?;
    let expected = validate_revision(expected_revision)?;
    pool.with_rw_tx(move |tx| Box::pin(async move {
        let client = PgRwClient::Tx(tx);
        prepare_hiring_tx(&client).await?;
        lock_active_user(&client, &actor).await?;
        let team = lock_team(&client, &actor, &tid, true).await?;
        if team.revision != expected { return Err(conflict(ERR_CODE_TEAM_CONFLICT, TEAM_CONFLICT_MSG)); }
        if client.query_opt(RENAME_TEAM_SQL, &[&tid, &clean_name, &expected]).await.map_err(map_pg_error)?.is_none() {
            return Err(conflict(ERR_CODE_TEAM_CONFLICT, TEAM_CONFLICT_MSG));
        }
        Ok(crate::http_types::json_ok())
    }))
}

pub fn list_members(pool: &PgRwPool, actor_id: &str, team_id: &str) -> Result<Value, PgRwError> {
    let actor = require_actor(actor_id)?;
    let tid = validate_uuid(team_id)?;
    pool.with_rw_tx(move |tx| Box::pin(async move {
        let client = PgRwClient::Tx(tx);
        prepare_hiring_tx(&client).await?;
        lock_active_user(&client, &actor).await?;
        let team = lock_team(&client, &actor, &tid, false).await?;
        let rows = client.query(LIST_MEMBERS_SQL, &[&tid]).await.map_err(map_pg_error)?;
        let mut items = Vec::with_capacity(rows.len());
        for row in rows {
            let user_id: String = row.try_get(0).map_err(decode_err)?;
            let name: Option<String> = row.try_get(1).map_err(decode_err)?;
            items.push(json!({
                "userId": user_id,
                "displayName": display_name(name.as_deref()),
                "role": if user_id == team.owner_id { "owner" } else { "member" },
                "status": row.try_get::<_, String>(2).map_err(decode_err)?,
                "inviteExpiresAt": row.try_get::<_, Option<String>>(3).map_err(decode_err)?,
            }));
        }
        Ok(Value::Array(items))
    }))
}

pub fn invite_member(pool: &PgRwPool, actor_id: &str, team_id: &str, target_account_id: &str) -> Result<Value, PgRwError> {
    let actor = require_actor(actor_id)?;
    let tid = validate_uuid(team_id)?;
    let target = validate_account_id(target_account_id)?;
    pool.with_rw_tx(move |tx| Box::pin(async move {
        let client = PgRwClient::Tx(tx);
        prepare_hiring_tx(&client).await?;
        lock_active_user(&client, &actor).await?;
        let _team = lock_team(&client, &actor, &tid, true).await?;
        if actor == target { return Err(conflict(ERR_CODE_SELF_INVITE, SELF_INVITE_MSG)); }
        lock_active_user(&client, &target).await?;
        if is_blocked(&client, &actor, &target).await? { return Err(PgRwError::Forbidden(INVITE_BLOCKED_MSG.into())); }
        let count: i32 = client.query_opt(COUNT_LIVE_MEMBERS_SQL, &[&tid]).await.map_err(map_pg_error)?
            .ok_or_else(|| PgRwError::Unavailable(UNAVAILABLE_STORE_MSG.into()))?
            .try_get(0).map_err(decode_err)?;
        if count >= MAX_TEAM_MEMBERS { return Err(PgRwError::RateLimited(MEMBER_LIMIT_MSG.into())); }
        if client.query_opt(UPSERT_INVITATION_SQL, &[&tid, &target]).await.map_err(map_pg_error)?.is_none() {
            return Err(conflict(ERR_CODE_INVITE_EXISTS, INVITE_EXISTS_MSG));
        }
        Ok(crate::http_types::json_ok())
    }))
}

pub fn list_invitations(pool: &PgRwPool, actor_id: &str) -> Result<Value, PgRwError> {
    let actor = require_actor(actor_id)?;
    pool.with_rw_tx(move |tx| Box::pin(async move {
        let client = PgRwClient::Tx(tx);
        prepare_hiring_tx(&client).await?;
        lock_active_user(&client, &actor).await?;
        let rows = client.query(LIST_INVITATIONS_SQL, &[&actor]).await.map_err(map_pg_error)?;
        let mut items = Vec::with_capacity(rows.len());
        for row in rows {
            items.push(json!({
                "teamId": row.try_get::<_, String>(0).map_err(decode_err)?,
                "teamName": row.try_get::<_, String>(1).map_err(decode_err)?,
                "expiresAt": row.try_get::<_, String>(2).map_err(decode_err)?,
                "revision": row.try_get::<_, i32>(3).map_err(decode_err)?,
            }));
        }
        Ok(Value::Array(items))
    }))
}

pub fn respond_invitation(pool: &PgRwPool, actor_id: &str, team_id: &str, accept: bool, invite_revision: i32) -> Result<Value, PgRwError> {
    let actor = require_actor(actor_id)?;
    let tid = validate_uuid(team_id)?;
    let rev = validate_revision(invite_revision)?;
    pool.with_rw_tx(move |tx| Box::pin(async move {
        let client = PgRwClient::Tx(tx);
        prepare_hiring_tx(&client).await?;
        lock_active_user(&client, &actor).await?;
        let Some(team_row) = client.query_opt(LOCK_TEAM_FOR_UPDATE_SQL, &[&tid]).await.map_err(map_pg_error)? else {
            return Err(PgRwError::NotFound(TEAM_MISSING_MSG.into()));
        };
        let owner_id: String = team_row.try_get(1).map_err(decode_err)?;
        lock_active_user(&client, &owner_id).await?;
        if accept && is_blocked(&client, &actor, &owner_id).await? {
            return Err(PgRwError::Forbidden(ACCEPT_BLOCKED_MSG.into()));
        }
        let next_status = if accept { "active" } else { "left" };
        if client.query_opt(RESPOND_INVITATION_SQL, &[&tid, &actor, &next_status, &rev]).await.map_err(map_pg_error)?.is_none() {
            return Err(conflict(ERR_CODE_INVITE_MISSING, INVITE_MISSING_MSG));
        }
        Ok(json!({ "ok": true, "documentAccessGranted": false }))
    }))
}

pub fn remove_member(pool: &PgRwPool, actor_id: &str, team_id: &str, target_account_id: &str) -> Result<Value, PgRwError> {
    let actor = require_actor(actor_id)?;
    let tid = validate_uuid(team_id)?;
    let target = validate_account_id(target_account_id)?;
    pool.with_rw_tx(move |tx| Box::pin(async move {
        let client = PgRwClient::Tx(tx);
        prepare_hiring_tx(&client).await?;
        lock_active_user(&client, &actor).await?;
        let team = lock_team(&client, &actor, &tid, actor != target).await?;
        if team.owner_id == target { return Err(conflict(ERR_CODE_OWNER_PROTECTED, OWNER_PROTECTED_MSG)); }
        if client.query_opt(REMOVE_MEMBER_SQL, &[&tid, &target]).await.map_err(map_pg_error)?.is_none() {
            return Err(PgRwError::NotFound(MEMBER_NOT_FOUND_MSG.into()));
        }
        client.execute(DELETE_MEMBER_FROM_GROUPS_SQL, &[&tid, &target]).await.map_err(map_pg_error)?;
        Ok(crate::http_types::json_ok())
    }))
}

pub fn list_groups(pool: &PgRwPool, actor_id: &str, team_id: &str) -> Result<Value, PgRwError> {
    let actor = require_actor(actor_id)?;
    let tid = validate_uuid(team_id)?;
    pool.with_rw_tx(move |tx| Box::pin(async move {
        let client = PgRwClient::Tx(tx);
        prepare_hiring_tx(&client).await?;
        lock_active_user(&client, &actor).await?;
        let _team = lock_team(&client, &actor, &tid, false).await?;
        let rows = client.query(LIST_GROUPS_SQL, &[&tid]).await.map_err(map_pg_error)?;
        let mut items = Vec::with_capacity(rows.len());
        for row in rows {
            items.push(json!({
                "id": row.try_get::<_, String>(0).map_err(decode_err)?,
                "teamId": tid,
                "name": row.try_get::<_, String>(1).map_err(decode_err)?,
                "memberIds": row.try_get::<_, Vec<String>>(2).map_err(decode_err)?,
            }));
        }
        Ok(Value::Array(items))
    }))
}

pub fn create_group(pool: &PgRwPool, actor_id: &str, team_id: &str, name: &str, member_ids: &[String]) -> Result<Value, PgRwError> {
    save_group_inner(pool, actor_id, team_id, None, name, member_ids)
}

pub fn update_group(pool: &PgRwPool, actor_id: &str, team_id: &str, group_id: &str, name: &str, member_ids: &[String]) -> Result<Value, PgRwError> {
    let gid = validate_uuid(group_id)?;
    save_group_inner(pool, actor_id, team_id, Some(gid), name, member_ids)
}

fn save_group_inner(pool: &PgRwPool, actor_id: &str, team_id: &str, group_id: Option<String>, name: &str, member_ids: &[String]) -> Result<Value, PgRwError> {
    let actor = require_actor(actor_id)?;
    let tid = validate_uuid(team_id)?;
    let clean_name = validate_trimmed_text(name, MAX_GROUP_NAME_UTF16)?;
    let sorted_members = validate_group_members(member_ids)?;
    pool.with_rw_tx(move |tx| Box::pin(async move {
        let client = PgRwClient::Tx(tx);
        prepare_hiring_tx(&client).await?;
        lock_active_user(&client, &actor).await?;
        let _team = lock_team(&client, &actor, &tid, true).await?;
        if !sorted_members.is_empty() {
            let active_count: i32 = client.query_opt(COUNT_ACTIVE_MEMBERS_IN_LIST_SQL, &[&tid, &sorted_members]).await.map_err(map_pg_error)?
                .ok_or_else(|| PgRwError::Unavailable(UNAVAILABLE_STORE_MSG.into()))?
                .try_get(0).map_err(decode_err)?;
            if usize::try_from(active_count).ok() != Some(sorted_members.len()) {
                return Err(PgRwError::Forbidden(GROUP_MEMBER_FORBIDDEN_MSG.into()));
            }
        }
        let exclude_id = group_id.as_deref().unwrap_or("");
        if client.query_opt(FIND_DUPLICATE_GROUP_SQL, &[&tid, &clean_name, &exclude_id]).await.map_err(map_pg_error)?.is_some() {
            return Err(conflict(ERR_CODE_GROUP_DUPLICATE, GROUP_DUPLICATE_MSG));
        }
        let gid = match group_id {
            Some(existing) => {
                if client.query_opt(UPDATE_GROUP_NAME_SQL, &[&existing, &tid, &clean_name]).await.map_err(map_pg_error)?.is_none() {
                    return Err(PgRwError::NotFound(GROUP_NOT_FOUND_MSG.into()));
                }
                existing
            }
            None => {
                let count: i32 = client.query_opt(COUNT_TEAM_GROUPS_SQL, &[&tid]).await.map_err(map_pg_error)?
                    .ok_or_else(|| PgRwError::Unavailable(UNAVAILABLE_STORE_MSG.into()))?
                    .try_get(0).map_err(decode_err)?;
                if count >= MAX_TEAM_GROUPS { return Err(PgRwError::RateLimited(GROUP_LIMIT_MSG.into())); }
                let new_id = random_uuid_v4();
                client.execute(INSERT_GROUP_SQL, &[&new_id, &tid, &clean_name]).await.map_err(|err| {
                    match err.as_db_error().map(|e| e.code().code()) {
                        Some("23505") => conflict(ERR_CODE_GROUP_DUPLICATE, GROUP_DUPLICATE_MSG),
                        _ => map_pg_error(err),
                    }
                })?;
                new_id
            }
        };
        client.execute(DELETE_GROUP_MEMBERS_SQL, &[&gid, &tid]).await.map_err(map_pg_error)?;
        for member_id in &sorted_members {
            client.execute(INSERT_GROUP_MEMBER_SQL, &[&gid, &tid, member_id]).await.map_err(map_pg_error)?;
        }
        Ok(json!({ "id": gid }))
    }))
}

pub fn delete_group(pool: &PgRwPool, actor_id: &str, team_id: &str, group_id: &str) -> Result<Value, PgRwError> {
    let actor = require_actor(actor_id)?;
    let tid = validate_uuid(team_id)?;
    let gid = validate_uuid(group_id)?;
    pool.with_rw_tx(move |tx| Box::pin(async move {
        let client = PgRwClient::Tx(tx);
        prepare_hiring_tx(&client).await?;
        lock_active_user(&client, &actor).await?;
        let _team = lock_team(&client, &actor, &tid, true).await?;
        if client.query_opt(DELETE_GROUP_SQL, &[&gid, &tid]).await.map_err(map_pg_error)?.is_none() {
            return Err(PgRwError::NotFound(GROUP_NOT_FOUND_MSG.into()));
        }
        Ok(crate::http_types::json_ok())
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    const ALL_SQL: &[&str] = &[
        SET_LOCK_TIMEOUT_SQL, REQUIRE_HIRING_READY_SQL, LOCK_ACTIVE_USER_SQL, LOCK_TEAM_OWNER_ADVISORY_SQL,
        LOCK_TEAM_FOR_UPDATE_SQL, CHECK_ACTIVE_TEAM_MEMBER_SQL, CHECK_BLOCK_PAIR_SQL, LIST_TEAMS_SQL,
        COUNT_OWNED_TEAMS_SQL, INSERT_TEAM_SQL, INSERT_ACTIVE_MEMBER_SQL, RENAME_TEAM_SQL, LIST_MEMBERS_SQL,
        COUNT_LIVE_MEMBERS_SQL, UPSERT_INVITATION_SQL, LIST_INVITATIONS_SQL, RESPOND_INVITATION_SQL,
        REMOVE_MEMBER_SQL, DELETE_MEMBER_FROM_GROUPS_SQL, LIST_GROUPS_SQL, COUNT_ACTIVE_MEMBERS_IN_LIST_SQL,
        FIND_DUPLICATE_GROUP_SQL, UPDATE_GROUP_NAME_SQL, COUNT_TEAM_GROUPS_SQL, INSERT_GROUP_SQL,
        DELETE_GROUP_MEMBERS_SQL, INSERT_GROUP_MEMBER_SQL, DELETE_GROUP_SQL,
    ];

    #[test]
    fn contains_zero_runtime_ddl_and_formats_timestamptz_as_utc_iso() {
        for sql in ALL_SQL {
            let upper = sql.to_ascii_uppercase();
            for forbidden in ["CREATE ", "ALTER ", "DROP ", "TRUNCATE "] {
                assert!(!upper.contains(forbidden), "unexpected DDL in {sql}");
            }
            assert!(!sql.contains(';'), "unexpected multi-statement SQL: {sql}");
        }
        let iso = r#"to_char((m.invite_expires_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;
        assert!(LIST_MEMBERS_SQL.contains(iso) && LIST_INVITATIONS_SQL.contains(iso));
        assert!(UPSERT_INVITATION_SQL.contains("clock_timestamp() + interval '7 days'"));
        assert!(UPSERT_INVITATION_SQL.contains("COALESCE(creator_hiring_team_member.invite_expires_at <= clock_timestamp(), true)"));
        assert!(RESPOND_INVITATION_SQL.contains("invite_expires_at > clock_timestamp()") && RESPOND_INVITATION_SQL.contains("user_id = $2::text"));
    }

    #[test]
    fn preserves_locking_and_cas_invariants_and_validates_inputs() {
        assert!(LOCK_TEAM_FOR_UPDATE_SQL.contains("FOR UPDATE") && LOCK_ACTIVE_USER_SQL.contains("FOR SHARE"));
        assert!(RENAME_TEAM_SQL.contains("revision = $3::int4") && COUNT_ACTIVE_MEMBERS_IN_LIST_SQL.contains("ANY($2::text[])"));
        assert!(LOCK_TEAM_OWNER_ADVISORY_SQL.contains("hashtextextended('hiring-teams:' || $1::text, 0)"));
        assert!(validate_uuid("550e8400-e29b-41d4-a716-446655440000").is_ok() && validate_uuid("not-a-uuid").is_err());
        assert!(validate_account_id("creator_1").is_ok() && validate_account_id("bad\0id").is_err());
        assert_eq!(validate_trimmed_text("  선화 팀  ", MAX_TEAM_NAME_UTF16).unwrap(), "선화 팀");
        assert!(validate_trimmed_text("   ", MAX_TEAM_NAME_UTF16).is_err() && validate_trimmed_text("line\x07bad", MAX_TEAM_NAME_UTF16).is_err());
        assert_eq!(validate_group_members(&["u2".into(), "u1".into()]).unwrap(), vec!["u1".to_string(), "u2".to_string()]);
        assert!(validate_group_members(&["u1".into(), "u1".into()]).is_err());
        assert!(matches!(map_pg_sqlstate("55P03", "locked".into()), PgRwError::Conflict { code: Some(c), .. } if c == ERR_CODE_CONCURRENT_MODIFICATION));
    }
}
