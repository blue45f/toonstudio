#![forbid(unsafe_code)]
//! `0085`(+`0112`) 팀 워크스페이스 8개 라우트 PG17 직접 읽기/쓰기 저장소.

pub mod commands;

pub use commands::*;

use deadpool_postgres::Transaction;
use serde_json::{json, Value};
use tokio_postgres::types::ToSql;
use tokio_postgres::Row;

use crate::crypto::{random_uuid_v4, sha256_hex};
use crate::pg_rw::{PgRwClient, PgRwError, PgRwPool};

use super::sql;
use super::{
    acquire_advisory_xact_lock, conflict_err, decode_err, is_valid_invite_token,
    load_workspace_admission_policy_tx, load_workspace_policy_client, map_prod_pg_error,
    map_prod_sqlstate, next_seoul_day_iso, quota_err, request_sha256_digest, require_actor,
    require_identity, require_receipt_uuid, set_lock_timeout_tx, strip_secret_fields, trim_bounded,
    ADV_LOCK_TEAM_WORKSPACE, IDEMPOTENCY_CONFLICT_MSG, INVALID_INPUT_MSG, INVALID_USER_MSG,
    TEAM_OWNER_INVARIANT_MSG, TEAM_OWNER_TRIGGER_MARKER,
};

pub const WORKSPACE_NOT_FOUND_MSG: &str = "접근 가능한 워크스페이스가 없어요.";
pub const WORKSPACE_OWNER_ONLY_MSG: &str = "작업방 소유자만 이 설정을 관리할 수 있어요.";
pub const WORKSPACE_USAGE_MANAGER_MSG: &str = "운영 사용량은 관리자만 확인할 수 있어요.";
pub const WORKSPACE_AUDIT_MANAGER_MSG: &str = "감사 로그는 관리자만 확인할 수 있어요.";
pub const WORKSPACE_MANAGE_REQUIRED_MSG: &str = "관리 권한이 필요해요.";
pub const WORKSPACE_REVISION_CONFLICT_MSG: &str =
    "다른 변경이 있어요. 새로고침 후 다시 확인해주세요.";
pub const WORKSPACE_INVITE_EMAIL_VERIFY_MSG: &str = "초대받은 이메일의 인증이 필요해요.";
pub const WORKSPACE_INVITE_NOT_FOUND_MSG: &str =
    "사용 가능한 초대가 없어요. 초대받은 이메일로 로그인해주세요.";
pub const WORKSPACE_INVITE_USED_MSG: &str = "이미 사용된 초대예요.";
pub const WORKSPACE_ADMIN_OWNER_ONLY_MSG: &str = "관리자 초대는 소유자만 할 수 있어요.";
pub const WORKSPACE_ADMIN_ROLE_OWNER_ONLY_MSG: &str = "관리자 권한 변경은 소유자만 할 수 있어요.";
pub const WORKSPACE_ALREADY_MEMBER_MSG: &str = "이미 참여한 구성원이에요.";
pub const WORKSPACE_MEMBER_NOT_FOUND_MSG: &str = "구성원을 찾을 수 없어요.";
pub const WORKSPACE_OWNER_PROTECTED_MSG: &str = "소유권을 먼저 이전해주세요.";
pub const WORKSPACE_TRANSFER_OWNER_ONLY_MSG: &str = "소유자만 이전할 수 있어요.";
pub const WORKSPACE_ALREADY_OWNER_MSG: &str = "현재 소유자예요.";
pub const WORKSPACE_RECIPIENT_NOT_MEMBER_MSG: &str = "받는 사람이 이 팀의 구성원이 아니에요.";
pub const WORKSPACE_WORK_NOT_LINKED_MSG: &str = "이 팀에 연결된 작품이 아니에요.";
pub const WORKSPACE_WORK_OWNER_ONLY_MSG: &str = "작품 소유자만 소유권을 이전할 수 있어요.";
pub const WORKSPACE_ATTACH_OWNED_ONLY_MSG: &str = "직접 소유한 작품만 연결할 수 있어요.";
pub const WORKSPACE_PROJECT_LINKED_OTHER_MSG: &str = "다른 워크스페이스에 연결된 작품이에요.";

pub fn is_workspace_manager(role: &str) -> bool {
    matches!(role, "owner" | "admin")
}

/// `check_production_team_owner()`(`23514`) 지연 트리거를 명시적으로 매핑한다.
pub fn map_team_workspace_pg_error(err: tokio_postgres::Error) -> PgRwError {
    if let Some(db_err) = err.as_db_error() {
        if db_err.code().code() == "23514"
            && db_err
                .message()
                .to_ascii_lowercase()
                .contains(TEAM_OWNER_TRIGGER_MARKER)
        {
            return conflict_err(
                Some("workspace_owner_invariant"),
                TEAM_OWNER_INVARIANT_MSG,
                None,
            );
        }
        return map_prod_sqlstate(db_err.code().code(), Some(db_err.message()));
    }
    map_prod_pg_error(err)
}

#[derive(Debug, Clone)]
pub(super) struct ActiveUser {
    pub(super) email: Option<String>,
    pub(super) email_verified: bool,
}

#[derive(Debug, Clone)]
pub(super) struct WorkspaceRow {
    pub(super) id: String,
    pub(super) revision: i32,
    pub(super) role: String,
}

fn summary_from_row(row: &Row) -> Result<Value, PgRwError> {
    let role: String = row.try_get(5).map_err(decode_err)?;
    let pending_raw: i64 = row.try_get(8).map_err(decode_err)?;
    Ok(json!({
        "id": row.try_get::<_, String>(0).map_err(decode_err)?,
        "name": row.try_get::<_, String>(1).map_err(decode_err)?,
        "ownerUserId": row.try_get::<_, String>(2).map_err(decode_err)?,
        "revision": row.try_get::<_, i32>(3).map_err(decode_err)?,
        "role": &role,
        "createdAt": row.try_get::<_, String>(4).map_err(decode_err)?,
        "projectCount": row.try_get::<_, i64>(6).map_err(decode_err)?,
        "memberCount": row.try_get::<_, i64>(7).map_err(decode_err)?,
        "pendingInvites": if is_workspace_manager(&role) { pending_raw } else { 0 },
    }))
}

async fn active_user_client(client: &PgRwClient<'_>, actor: &str) -> Result<ActiveUser, PgRwError> {
    let row = client
        .query_opt(sql::SELECT_ACTIVE_USER_CLIENT_SQL, &[&actor])
        .await
        .map_err(map_team_workspace_pg_error)?
        .ok_or_else(|| PgRwError::Forbidden(INVALID_USER_MSG.to_string()))?;
    Ok(ActiveUser {
        email: row.try_get(1).map_err(decode_err)?,
        email_verified: row.try_get(2).map_err(decode_err)?,
    })
}

pub(super) async fn lock_active_users_sorted_tx(
    tx: &Transaction<'_>,
    user_ids: &[String],
) -> Result<std::collections::HashSet<String>, PgRwError> {
    let mut ids: Vec<String> = user_ids
        .iter()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .collect();
    ids.sort();
    ids.dedup();
    if ids.is_empty() {
        return Ok(std::collections::HashSet::new());
    }
    // 잠금 순서 DAG: user(id ASC FOR SHARE) -> workspace -> creator_work
    let rows = tx
        .query(sql::SELECT_ACTIVE_USERS_FOR_SHARE_SQL, &[&ids])
        .await
        .map_err(map_team_workspace_pg_error)?;
    let mut active = std::collections::HashSet::with_capacity(rows.len());
    for row in rows {
        active.insert(row.try_get::<_, String>(0).map_err(decode_err)?);
    }
    Ok(active)
}

pub(super) async fn active_user_tx(tx: &Transaction<'_>, actor: &str) -> Result<ActiveUser, PgRwError> {
    let row = tx
        .query_opt(sql::SELECT_ACTIVE_USER_FOR_SHARE_SQL, &[&actor])
        .await
        .map_err(map_team_workspace_pg_error)?
        .ok_or_else(|| PgRwError::Forbidden(INVALID_USER_MSG.to_string()))?;
    Ok(ActiveUser {
        email: row.try_get(1).map_err(decode_err)?,
        email_verified: row.try_get(2).map_err(decode_err)?,
    })
}

pub(super) async fn access_tx(
    tx: &Transaction<'_>,
    actor: &str,
    workspace_id: &str,
    for_update: bool,
) -> Result<WorkspaceRow, PgRwError> {
    let query = if for_update {
        sql::SELECT_TEAM_WORKSPACE_FOR_UPDATE_SQL
    } else {
        sql::SELECT_TEAM_WORKSPACE_FOR_SHARE_SQL
    };
    let row = tx
        .query_opt(query, &[&actor, &workspace_id])
        .await
        .map_err(map_team_workspace_pg_error)?
        .ok_or_else(|| PgRwError::NotFound(WORKSPACE_NOT_FOUND_MSG.to_string()))?;
    Ok(WorkspaceRow {
        id: row.try_get(0).map_err(decode_err)?,
        revision: row.try_get(3).map_err(decode_err)?,
        role: row.try_get(5).map_err(decode_err)?,
    })
}

pub(super) async fn begin_team_write_tx(tx: &Transaction<'_>) -> Result<(), PgRwError> {
    set_lock_timeout_tx(tx).await?;
    acquire_advisory_xact_lock(tx, ADV_LOCK_TEAM_WORKSPACE).await
}

pub(super) async fn verify_owner_constraints_tx(tx: &Transaction<'_>) -> Result<(), PgRwError> {
    tx.batch_execute(sql::SET_TEAM_OWNER_CONSTRAINTS_IMMEDIATE_SQL)
        .await
        .map_err(map_team_workspace_pg_error)
}

pub(super) async fn read_receipt_tx(
    tx: &Transaction<'_>,
    actor: &str,
    mutation_id: &str,
    canonical: &Value,
) -> Result<Option<Value>, PgRwError> {
    let Some(row) = tx
        .query_opt(sql::SELECT_TEAM_RECEIPT_SQL, &[&actor, &mutation_id])
        .await
        .map_err(map_team_workspace_pg_error)?
    else {
        return Ok(None);
    };
    let saved_digest: String = row.try_get(0).map_err(decode_err)?;
    let saved_response: Value = row.try_get(1).map_err(decode_err)?;
    let workspace_id: String = row.try_get(2).map_err(decode_err)?;
    access_tx(tx, actor, &workspace_id, false).await?;
    if saved_digest != request_sha256_digest(canonical) {
        return Err(conflict_err(Some("idempotency_key_reuse"), IDEMPOTENCY_CONFLICT_MSG, None));
    }
    Ok(Some(strip_secret_fields(&saved_response)))
}

#[allow(clippy::too_many_arguments)]
pub(super) async fn record_mutation_tx(
    tx: &Transaction<'_>,
    workspace_id: &str,
    actor: &str,
    mutation_id: &str,
    canonical: &Value,
    result: &Value,
    action: &str,
    target_id: &str,
    revision: i32,
) -> Result<(), PgRwError> {
    let safe_response = strip_secret_fields(result);
    let digest = request_sha256_digest(canonical);
    tx.execute(
        sql::INSERT_TEAM_RECEIPT_SQL,
        &[&actor, &mutation_id, &workspace_id, &digest, &safe_response],
    )
    .await
    .map_err(map_team_workspace_pg_error)?;
    tx.execute(
        sql::INSERT_TEAM_AUDIT_SQL,
        &[&workspace_id, &actor, &action, &target_id, &revision],
    )
    .await
    .map_err(map_team_workspace_pg_error)?;
    Ok(())
}

pub(super) async fn workspace_capacity_tx(
    tx: &Transaction<'_>,
    workspace_id: &str,
) -> Result<i64, PgRwError> {
    tx.query_one(sql::COUNT_TEAM_CAPACITY_SQL, &[&workspace_id])
        .await
        .map_err(map_team_workspace_pg_error)?
        .try_get(0)
        .map_err(decode_err)
}

// ── 비잠금 읽기 API (`with_query_client`) ────────────────────────────────────

pub fn list_workspaces(pool: &PgRwPool, actor_id: &str) -> Result<Value, PgRwError> {
    let actor = require_actor(actor_id)?;
    pool.with_query_client(move |client| {
        Box::pin(async move {
            active_user_client(&client, &actor).await?;
            let rows = client
                .query(sql::LIST_TEAM_WORKSPACES_CLIENT_SQL, &[&actor])
                .await
                .map_err(map_team_workspace_pg_error)?;
            let mut workspaces = Vec::with_capacity(rows.len());
            for row in rows {
                workspaces.push(summary_from_row(&row)?);
            }
            Ok(json!({ "workspaces": workspaces }))
        })
    })
}

pub fn check_workspace_owner(
    pool: &PgRwPool,
    actor_id: &str,
    workspace_id: &str,
) -> Result<(), PgRwError> {
    let actor = require_actor(actor_id)?;
    let ws_id = require_identity(workspace_id, INVALID_INPUT_MSG)?;
    pool.with_query_client(move |client| {
        Box::pin(async move {
            active_user_client(&client, &actor).await?;
            let row = client
                .query_opt(sql::SELECT_TEAM_WORKSPACE_CLIENT_SQL, &[&actor, &ws_id])
                .await
                .map_err(map_team_workspace_pg_error)?
                .ok_or_else(|| PgRwError::NotFound(WORKSPACE_NOT_FOUND_MSG.to_string()))?;
            let owner_id: String = row.try_get(2).map_err(decode_err)?;
            let role: String = row.try_get(5).map_err(decode_err)?;
            if role != "owner" || owner_id != actor {
                return Err(PgRwError::Forbidden(WORKSPACE_OWNER_ONLY_MSG.to_string()));
            }
            Ok(())
        })
    })
}

pub fn detail_workspace(
    pool: &PgRwPool,
    actor_id: &str,
    workspace_id: &str,
) -> Result<Value, PgRwError> {
    let actor = require_actor(actor_id)?;
    let ws_id = require_identity(workspace_id, INVALID_INPUT_MSG)?;
    pool.with_query_client(move |client| {
        Box::pin(async move {
            active_user_client(&client, &actor).await?;
            let ws_row = client
                .query_opt(sql::SELECT_TEAM_WORKSPACE_CLIENT_SQL, &[&actor, &ws_id])
                .await
                .map_err(map_team_workspace_pg_error)?
                .ok_or_else(|| PgRwError::NotFound(WORKSPACE_NOT_FOUND_MSG.to_string()))?;
            let role: String = ws_row.try_get(5).map_err(decode_err)?;
            let summary = summary_from_row(&ws_row)?;
            let proj_rows = client
                .query(sql::LIST_TEAM_WORKSPACE_PROJECTS_CLIENT_SQL, &[&actor, &ws_id])
                .await
                .map_err(map_team_workspace_pg_error)?;
            let mut projects = Vec::with_capacity(proj_rows.len());
            for row in proj_rows {
                projects.push(json!({
                    "id": row.try_get::<_, String>(0).map_err(decode_err)?,
                    "workId": row.try_get::<_, String>(1).map_err(decode_err)?,
                    "title": row.try_get::<_, String>(2).map_err(decode_err)?,
                    "ownerUserId": row.try_get::<_, String>(3).map_err(decode_err)?,
                }));
            }
            let members = if role == "guest" {
                Vec::new()
            } else {
                let mrows = client
                    .query(sql::LIST_TEAM_MEMBERS_CLIENT_SQL, &[&ws_id])
                    .await
                    .map_err(map_team_workspace_pg_error)?;
                let mut list = Vec::with_capacity(mrows.len());
                for row in mrows {
                    list.push(json!({
                        "userId": row.try_get::<_, String>(0).map_err(decode_err)?,
                        "displayName": row.try_get::<_, String>(1).map_err(decode_err)?,
                        "role": row.try_get::<_, String>(2).map_err(decode_err)?,
                        "joinedAt": row.try_get::<_, String>(3).map_err(decode_err)?,
                    }));
                }
                list
            };
            let invites = if !is_workspace_manager(&role) {
                Vec::new()
            } else {
                let irows = client
                    .query(sql::LIST_TEAM_PENDING_INVITES_CLIENT_SQL, &[&ws_id])
                    .await
                    .map_err(map_team_workspace_pg_error)?;
                let mut list = Vec::with_capacity(irows.len());
                for row in irows {
                    list.push(json!({
                        "id": row.try_get::<_, String>(0).map_err(decode_err)?,
                        "email": row.try_get::<_, String>(1).map_err(decode_err)?,
                        "role": row.try_get::<_, String>(2).map_err(decode_err)?,
                        "expiresAt": row.try_get::<_, String>(3).map_err(decode_err)?,
                    }));
                }
                list
            };
            Ok(json!({
                "workspace": summary,
                "projects": projects,
                "members": members,
                "invites": invites,
            }))
        })
    })
}

pub fn usage_workspace(
    pool: &PgRwPool,
    actor_id: &str,
    workspace_id: &str,
    now_ms: u64,
) -> Result<Value, PgRwError> {
    let actor = require_actor(actor_id)?;
    let ws_id = require_identity(workspace_id, INVALID_INPUT_MSG)?;
    pool.with_query_client(move |client| {
        Box::pin(async move {
            active_user_client(&client, &actor).await?;
            let ws_row = client
                .query_opt(sql::SELECT_TEAM_WORKSPACE_CLIENT_SQL, &[&actor, &ws_id])
                .await
                .map_err(map_team_workspace_pg_error)?
                .ok_or_else(|| PgRwError::NotFound(WORKSPACE_NOT_FOUND_MSG.to_string()))?;
            let owner_id: String = ws_row.try_get(2).map_err(decode_err)?;
            let role: String = ws_row.try_get(5).map_err(decode_err)?;
            if !is_workspace_manager(&role) {
                return Err(PgRwError::Forbidden(WORKSPACE_USAGE_MANAGER_MSG.to_string()));
            }
            let counts = client
                .query_opt(sql::SELECT_TEAM_USAGE_COUNTS_CLIENT_SQL, &[&owner_id, &ws_id])
                .await
                .map_err(map_team_workspace_pg_error)?
                .ok_or_else(|| PgRwError::Unavailable("워크스페이스 사용량을 조회하지 못했어요.".to_string()))?;
            let limits = load_workspace_policy_client(&client, now_ms).await?;
            Ok(json!({
                "policy": {
                    "version": "free-operations-v1.1",
                    "ownedWorkspaces": limits.owned_workspaces,
                    "projectsPerWorkspace": limits.projects_per_workspace,
                    "membersPerWorkspace": limits.members_per_workspace,
                    "dailyRealtimeMinutes": limits.daily_realtime_minutes,
                    "dailyExportCount": limits.daily_export_count,
                },
                "workspaceId": ws_id,
                "operationMode": limits.mode,
                "policyRevision": limits.revision,
                "counters": {
                    "ownedWorkspaces": counts.try_get::<_, i64>(0).map_err(decode_err)?,
                    "projects": counts.try_get::<_, i64>(1).map_err(decode_err)?,
                    "members": counts.try_get::<_, i64>(2).map_err(decode_err)?,
                    "pendingInvites": counts.try_get::<_, i64>(3).map_err(decode_err)?,
                },
                "originalStorage": { "status": "not-instrumented", "usedBytes": Value::Null },
                "nextDailyResetAt": next_seoul_day_iso(now_ms),
                "externalAiEnabled": false,
                "meteredProvidersEnabled": false,
            }))
        })
    })
}

pub fn audit_workspace(
    pool: &PgRwPool,
    actor_id: &str,
    workspace_id: &str,
    query: WorkspaceAuditQuery,
) -> Result<Value, PgRwError> {
    let actor = require_actor(actor_id)?;
    let ws_id = require_identity(workspace_id, INVALID_INPUT_MSG)?;
    let (where_sql, filter_params, next_idx) = build_audit_where_clause(&query)?;
    let fetch_limit = audit_fetch_limit(query.limit);
    let page_size = usize::try_from(fetch_limit.saturating_sub(1)).unwrap_or(AUDIT_DEFAULT_LIMIT);
    let sql_text = format!(
        "{}{where_sql} ORDER BY a.id DESC LIMIT ${next_idx}::int8",
        sql::TEAM_AUDIT_SELECT_PREFIX
    );
    pool.with_query_client(move |client| {
        Box::pin(async move {
            active_user_client(&client, &actor).await?;
            let ws_row = client
                .query_opt(sql::SELECT_TEAM_WORKSPACE_CLIENT_SQL, &[&actor, &ws_id])
                .await
                .map_err(map_team_workspace_pg_error)?
                .ok_or_else(|| PgRwError::NotFound(WORKSPACE_NOT_FOUND_MSG.to_string()))?;
            let role: String = ws_row.try_get(5).map_err(decode_err)?;
            if !is_workspace_manager(&role) {
                return Err(PgRwError::Forbidden(WORKSPACE_AUDIT_MANAGER_MSG.to_string()));
            }
            let mut bound: Vec<&(dyn ToSql + Sync)> = Vec::with_capacity(filter_params.len() + 2);
            bound.push(&ws_id);
            for param in &filter_params {
                match param {
                    AuditFilterParam::Text(val) => bound.push(val),
                    AuditFilterParam::Int8(val) => bound.push(val),
                }
            }
            bound.push(&fetch_limit);
            let rows = client
                .query(&sql_text, &bound)
                .await
                .map_err(map_team_workspace_pg_error)?;
            let has_more = rows.len() > page_size;
            let page = if has_more { &rows[..page_size] } else { &rows[..] };
            let mut entries = Vec::with_capacity(page.len());
            let mut last_id: Option<i64> = None;
            for row in page {
                let id: i64 = row.try_get(0).map_err(decode_err)?;
                last_id = Some(id);
                entries.push(json!({
                    "id": id,
                    "actorUserId": row.try_get::<_, String>(1).map_err(decode_err)?,
                    "actorDisplayName": row.try_get::<_, String>(2).map_err(decode_err)?,
                    "action": row.try_get::<_, String>(3).map_err(decode_err)?,
                    "targetId": row.try_get::<_, String>(4).map_err(decode_err)?,
                    "targetDisplayName": row.try_get::<_, Option<String>>(5).map_err(decode_err)?,
                    "revision": row.try_get::<_, i32>(6).map_err(decode_err)?,
                    "occurredAt": row.try_get::<_, String>(7).map_err(decode_err)?,
                }));
            }
            Ok(json!({
                "workspaceId": ws_id,
                "entries": entries,
                "nextCursor": if has_more { last_id } else { None },
            }))
        })
    })
}

pub fn preview_workspace_invite(
    pool: &PgRwPool,
    actor_id: &str,
    token: &str,
) -> Result<Value, PgRwError> {
    let actor = require_actor(actor_id)?;
    if !is_valid_invite_token(token) {
        return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
    }
    let token_hash = sha256_hex(token.as_bytes());
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let user = active_user_client(&client, &actor).await?;
            let Some(user_email) = user.email.filter(|_| user.email_verified) else {
                return Err(PgRwError::Forbidden(WORKSPACE_INVITE_EMAIL_VERIFY_MSG.to_string()));
            };
            let row = client
                .query_opt(sql::PREVIEW_TEAM_INVITE_CLIENT_SQL, &[&token_hash, &actor])
                .await
                .map_err(map_team_workspace_pg_error)?
                .ok_or_else(|| PgRwError::NotFound(WORKSPACE_INVITE_NOT_FOUND_MSG.to_string()))?;
            let inv_email: String = row.try_get(1).map_err(decode_err)?;
            if inv_email != user_email.trim().to_ascii_lowercase() {
                return Err(PgRwError::NotFound(WORKSPACE_INVITE_NOT_FOUND_MSG.to_string()));
            }
            Ok(json!({
                "workspaceId": row.try_get::<_, String>(0).map_err(decode_err)?,
                "workspaceName": row.try_get::<_, String>(5).map_err(decode_err)?,
                "role": row.try_get::<_, String>(2).map_err(decode_err)?,
                "inviterName": row.try_get::<_, String>(6).map_err(decode_err)?,
                "expiresAt": row.try_get::<_, String>(4).map_err(decode_err)?,
                "alreadyAccepted": row.try_get::<_, bool>(3).map_err(decode_err)?,
                "alreadyMember": row.try_get::<_, bool>(7).map_err(decode_err)?,
            }))
        })
    })
}

// ── 트랜잭션 쓰기 API (`with_rw_tx`, 자문 잠금 `(173205, 1101)`) ─────────────

pub fn create_workspace(
    pool: &PgRwPool,
    actor_id: &str,
    name: &str,
    mutation_id: &str,
    now_ms: u64,
) -> Result<Value, PgRwError> {
    let actor = require_actor(actor_id)?;
    let ws_name = trim_bounded(name, 1, 20, INVALID_INPUT_MSG)?;
    let mid = require_receipt_uuid(mutation_id, INVALID_INPUT_MSG)?;
    let canonical = json!({ "type": "create", "name": &ws_name, "mutationId": &mid });
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            begin_team_write_tx(tx).await?;
            active_user_tx(tx, &actor).await?;
            if let Some(replay) = read_receipt_tx(tx, &actor, &mid, &canonical).await? {
                return Ok(replay);
            }
            let limits = load_workspace_admission_policy_tx(tx, now_ms).await?;
            let owned: i64 = tx
                .query_one(sql::COUNT_TEAM_OWNED_SQL, &[&actor])
                .await
                .map_err(map_team_workspace_pg_error)?
                .try_get(0)
                .map_err(decode_err)?;
            if owned >= limits.owned_workspaces {
                return Err(quota_err("ownedWorkspaces", owned, limits.owned_workspaces));
            }
            let id = random_uuid_v4();
            tx.execute(sql::INSERT_TEAM_WORKSPACE_SQL, &[&id, &ws_name, &actor])
                .await
                .map_err(map_team_workspace_pg_error)?;
            tx.execute(sql::INSERT_TEAM_MEMBER_SQL, &[&id, &actor, &"owner"])
                .await
                .map_err(map_team_workspace_pg_error)?;
            let result = json!({ "workspaceId": &id, "revision": 0 });
            record_mutation_tx(tx, &id, &actor, &mid, &canonical, &result, "workspace.created", &id, 0).await?;
            verify_owner_constraints_tx(tx).await?;
            Ok(result)
        })
    })
}

pub fn accept_workspace_invite(
    pool: &PgRwPool,
    actor_id: &str,
    token: &str,
    mutation_id: &str,
    now_ms: u64,
) -> Result<Value, PgRwError> {
    let actor = require_actor(actor_id)?;
    if !is_valid_invite_token(token) {
        return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
    }
    let mid = require_receipt_uuid(mutation_id, INVALID_INPUT_MSG)?;
    let token_hash = sha256_hex(token.as_bytes());
    let canonical = json!({ "type": "accept-invite", "token": token, "mutationId": &mid });
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            begin_team_write_tx(tx).await?;
            let user = active_user_tx(tx, &actor).await?;
            let Some(user_email) = user.email.filter(|_| user.email_verified) else {
                return Err(PgRwError::Forbidden(WORKSPACE_INVITE_EMAIL_VERIFY_MSG.to_string()));
            };
            if let Some(replay) = read_receipt_tx(tx, &actor, &mid, &canonical).await? {
                return Ok(replay);
            }
            let inv = tx
                .query_opt(sql::SELECT_TEAM_INVITE_FOR_ACCEPT_SQL, &[&token_hash])
                .await
                .map_err(map_team_workspace_pg_error)?
                .ok_or_else(|| PgRwError::NotFound(WORKSPACE_INVITE_NOT_FOUND_MSG.to_string()))?;
            let inv_id: String = inv.try_get(0).map_err(decode_err)?;
            let ws_id: String = inv.try_get(1).map_err(decode_err)?;
            let inv_email: String = inv.try_get(2).map_err(decode_err)?;
            let inv_role: String = inv.try_get(3).map_err(decode_err)?;
            let was_accepted: bool = inv.try_get(4).map_err(decode_err)?;
            if inv_email != user_email.trim().to_ascii_lowercase() {
                return Err(PgRwError::NotFound(WORKSPACE_INVITE_NOT_FOUND_MSG.to_string()));
            }
            let ws_rev: i32 = tx
                .query_opt(sql::SELECT_TEAM_WORKSPACE_REVISION_FOR_UPDATE_SQL, &[&ws_id])
                .await
                .map_err(map_team_workspace_pg_error)?
                .ok_or_else(|| PgRwError::NotFound("사용 가능한 초대가 없어요.".to_string()))?
                .try_get(0)
                .map_err(decode_err)?;
            let is_member = tx
                .query_opt(sql::SELECT_TEAM_MEMBER_EXISTS_SQL, &[&ws_id, &actor])
                .await
                .map_err(map_team_workspace_pg_error)?
                .is_some();
            if was_accepted && !is_member {
                return Err(PgRwError::NotFound(WORKSPACE_INVITE_USED_MSG.to_string()));
            }
            if !is_member {
                let limits = load_workspace_admission_policy_tx(tx, now_ms).await?;
                let cap = workspace_capacity_tx(tx, &ws_id).await?;
                if cap > limits.members_per_workspace {
                    return Err(quota_err("members", cap, limits.members_per_workspace));
                }
                tx.execute(sql::INSERT_TEAM_MEMBER_SQL, &[&ws_id, &actor, &inv_role])
                    .await
                    .map_err(map_team_workspace_pg_error)?;
            }
            tx.execute(sql::MARK_TEAM_INVITE_ACCEPTED_SQL, &[&inv_id])
                .await
                .map_err(map_team_workspace_pg_error)?;
            let next_rev = ws_rev.saturating_add(i32::from(!was_accepted));
            tx.execute(sql::UPDATE_TEAM_WORKSPACE_REVISION_SQL, &[&ws_id, &next_rev])
                .await
                .map_err(map_team_workspace_pg_error)?;
            let result = json!({ "workspaceId": &ws_id, "revision": next_rev });
            record_mutation_tx(
                tx, &ws_id, &actor, &mid, &canonical, &result,
                "workspace.invite-accepted", &inv_id, next_rev,
            )
            .await?;
            verify_owner_constraints_tx(tx).await?;
            Ok(result)
        })
    })
}

#[cfg(test)]
mod tests {
    use super::super::{
        assert_lock_free_read_sql, assert_no_naive_timestamp_cast, assert_no_runtime_ddl,
        assert_no_token_hash_projection, assert_sequential_placeholders,
    };
    use super::*;

    #[test]
    fn advisory_lock_owner_trigger_and_secret_stripping_hold() {
        assert_eq!(ADV_LOCK_TEAM_WORKSPACE, (173_205, 1101));
        assert_eq!(
            map_prod_sqlstate("23514", Some(TEAM_OWNER_TRIGGER_MARKER)),
            conflict_err(Some("workspace_owner_invariant"), TEAM_OWNER_INVARIANT_MSG, None)
        );
        let stripped = strip_secret_fields(&json!({
            "workspaceId": "ws-1", "revision": 1, "invitationId": "inv-1",
            "token": "raw-invite-secret", "tokenHash": "deadbeef"
        }));
        assert_eq!(
            stripped,
            json!({ "workspaceId": "ws-1", "revision": 1, "invitationId": "inv-1" })
        );
        assert!(is_workspace_manager("owner") && is_workspace_manager("admin"));
        assert!(!is_workspace_manager("member") && !is_workspace_manager("guest"));
    }

    #[test]
    fn audit_filters_generate_sequential_placeholders_and_bounds() {
        assert_eq!(audit_fetch_limit(None), 51);
        assert_eq!(audit_fetch_limit(Some(0)), 2);
        assert_eq!(audit_fetch_limit(Some(500)), 101);
        let (where_sql, params, next_idx) = build_audit_where_clause(&WorkspaceAuditQuery {
            from: Some("2026-12-01T00:00:00.000Z".into()),
            to: Some("2026-12-27T00:00:00.000Z".into()),
            actor_user_id: Some("user-1".into()),
            action: Some("workspace.transfer-work-owner".into()),
            cursor: Some(42),
            limit: Some(25),
        })
        .unwrap();
        assert_eq!((params.len(), next_idx), (5, 7));
        let full_sql = format!(
            "{}{where_sql} ORDER BY a.id DESC LIMIT ${next_idx}::int8",
            sql::TEAM_AUDIT_SELECT_PREFIX
        );
        assert_no_runtime_ddl(&full_sql);
        assert_lock_free_read_sql(&full_sql);
        assert_no_naive_timestamp_cast(&full_sql);
        assert_no_token_hash_projection(&full_sql);
        assert_sequential_placeholders(&full_sql, 7);
    }

    #[test]
    fn workspace_sql_keeps_reads_lock_free_and_hides_token_hash() {
        for ro in [
            sql::LIST_TEAM_WORKSPACES_CLIENT_SQL,
            sql::SELECT_TEAM_WORKSPACE_CLIENT_SQL,
            sql::LIST_TEAM_WORKSPACE_PROJECTS_CLIENT_SQL,
            sql::LIST_TEAM_MEMBERS_CLIENT_SQL,
            sql::LIST_TEAM_PENDING_INVITES_CLIENT_SQL,
            sql::SELECT_TEAM_USAGE_COUNTS_CLIENT_SQL,
            sql::PREVIEW_TEAM_INVITE_CLIENT_SQL,
            sql::TEAM_AUDIT_SELECT_PREFIX,
        ] {
            assert_no_runtime_ddl(ro);
            assert_lock_free_read_sql(ro);
            assert_no_naive_timestamp_cast(ro);
            assert_no_token_hash_projection(ro);
        }
        assert_no_runtime_ddl(sql::SET_TEAM_OWNER_CONSTRAINTS_IMMEDIATE_SQL);
        assert_no_token_hash_projection(sql::SELECT_TEAM_INVITE_FOR_ACCEPT_SQL);
    }
}
