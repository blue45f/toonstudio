#![forbid(unsafe_code)]
//! `0085`(+`0112`) 팀 워크스페이스 9개 커맨드 및 감사 로그 필터 SQL 빌더.

use std::collections::HashSet;

use deadpool_postgres::Transaction;
use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};

use crate::crypto::{format_iso8601_utc, parse_iso8601_ms, random_uuid_v4, sha256_hex};
use crate::pg_rw::{PgRwError, PgRwPool};

use super::super::sql;
use super::super::{
    conflict_err, decode_err, generate_invite_token, load_workspace_admission_policy_tx,
    normalize_email, quota_err, require_actor, require_identity, require_receipt_uuid,
    trim_bounded, FREE_MEMBERS_PER_WORKSPACE, FREE_OWNED_WORKSPACES, FREE_PROJECTS_PER_WORKSPACE,
    INVALID_INPUT_MSG, INVALID_USER_MSG, INVITE_TTL_MS, MAX_REVISION,
};
use super::{
    access_tx, begin_team_write_tx, is_workspace_manager, lock_active_users_sorted_tx,
    map_team_workspace_pg_error, read_receipt_tx, record_mutation_tx, verify_owner_constraints_tx,
    workspace_capacity_tx, WorkspaceRow, WORKSPACE_ADMIN_OWNER_ONLY_MSG,
    WORKSPACE_ADMIN_ROLE_OWNER_ONLY_MSG, WORKSPACE_ALREADY_MEMBER_MSG, WORKSPACE_ALREADY_OWNER_MSG,
    WORKSPACE_ATTACH_OWNED_ONLY_MSG, WORKSPACE_MANAGE_REQUIRED_MSG,
    WORKSPACE_MEMBER_NOT_FOUND_MSG, WORKSPACE_OWNER_PROTECTED_MSG,
    WORKSPACE_PROJECT_LINKED_OTHER_MSG, WORKSPACE_RECIPIENT_NOT_MEMBER_MSG,
    WORKSPACE_REVISION_CONFLICT_MSG, WORKSPACE_TRANSFER_OWNER_ONLY_MSG,
    WORKSPACE_WORK_NOT_LINKED_MSG, WORKSPACE_WORK_OWNER_ONLY_MSG,
};

pub const AUDIT_DEFAULT_LIMIT: usize = 50;
pub const AUDIT_MAX_LIMIT: usize = 100;
pub const TEAM_WORKSPACE_AUDIT_ACTIONS: [&str; 11] = [
    "workspace.created",
    "workspace.rename",
    "workspace.invite",
    "workspace.revoke-invite",
    "workspace.change-member-role",
    "workspace.remove-member",
    "workspace.transfer-owner",
    "workspace.transfer-work-owner",
    "workspace.attach-project",
    "workspace.detach-project",
    "workspace.invite-accepted",
];

#[derive(Debug, Clone, Default)]
pub struct WorkspaceAuditQuery {
    pub from: Option<String>,
    pub to: Option<String>,
    pub actor_user_id: Option<String>,
    pub action: Option<String>,
    pub cursor: Option<i64>,
    pub limit: Option<usize>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum AuditFilterParam {
    Text(String),
    Int8(i64),
}

pub fn audit_fetch_limit(limit: Option<usize>) -> i64 {
    let resolved = limit.unwrap_or(AUDIT_DEFAULT_LIMIT).clamp(1, AUDIT_MAX_LIMIT);
    i64::try_from(resolved + 1).unwrap_or(51)
}

/// 감사 로그 필터를 `$1 = workspace_id` 기준의 순차 파라미터로 변환한다.
pub fn build_audit_where_clause(
    query: &WorkspaceAuditQuery,
) -> Result<(String, Vec<AuditFilterParam>, usize), PgRwError> {
    let from_ms = match query.from.as_deref() {
        Some(raw) => Some(
            parse_iso8601_ms(raw).ok_or_else(|| PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()))?,
        ),
        None => None,
    };
    let to_ms = match query.to.as_deref() {
        Some(raw) => Some(
            parse_iso8601_ms(raw).ok_or_else(|| PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()))?,
        ),
        None => None,
    };
    if let (Some(f), Some(t)) = (from_ms, to_ms) {
        if f >= t {
            return Err(PgRwError::BadRequest(
                "조회 기간의 시작은 종료보다 앞서야 해요.".to_string(),
            ));
        }
    }
    let mut clauses = Vec::new();
    let mut params = Vec::new();
    let mut next_idx = 2_usize;
    if let Some(ref from) = query.from {
        clauses.push(format!("a.occurred_at >= ${next_idx}::text::timestamptz"));
        params.push(AuditFilterParam::Text(from.clone()));
        next_idx += 1;
    }
    if let Some(ref to) = query.to {
        clauses.push(format!("a.occurred_at < ${next_idx}::text::timestamptz"));
        params.push(AuditFilterParam::Text(to.clone()));
        next_idx += 1;
    }
    if let Some(ref actor) = query.actor_user_id {
        let valid = require_identity(actor, INVALID_INPUT_MSG)?;
        clauses.push(format!("a.actor_user_id = ${next_idx}::text"));
        params.push(AuditFilterParam::Text(valid));
        next_idx += 1;
    }
    if let Some(ref action) = query.action {
        if !TEAM_WORKSPACE_AUDIT_ACTIONS.contains(&action.as_str()) {
            return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
        }
        clauses.push(format!("a.action = ${next_idx}::text"));
        params.push(AuditFilterParam::Text(action.clone()));
        next_idx += 1;
    }
    if let Some(cursor) = query.cursor {
        if cursor <= 0 {
            return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
        }
        clauses.push(format!("a.id < ${next_idx}::int8"));
        params.push(AuditFilterParam::Int8(cursor));
        next_idx += 1;
    }
    let sql_clause = if clauses.is_empty() {
        String::new()
    } else {
        format!(" AND {}", clauses.join(" AND "))
    };
    Ok((sql_clause, params, next_idx))
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "kebab-case", deny_unknown_fields)]
pub enum WorkspaceCommand {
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
    TransferWorkOwner {
        mutation_id: String,
        expected_revision: i64,
        project_id: String,
        user_id: String,
    },
    #[serde(rename_all = "camelCase")]
    AttachProject { mutation_id: String, expected_revision: i64, project_id: String },
    #[serde(rename_all = "camelCase")]
    DetachProject { mutation_id: String, expected_revision: i64, project_id: String },
}

impl WorkspaceCommand {
    fn type_name(&self) -> &'static str {
        match self {
            Self::Rename { .. } => "rename",
            Self::Invite { .. } => "invite",
            Self::RevokeInvite { .. } => "revoke-invite",
            Self::ChangeMemberRole { .. } => "change-member-role",
            Self::RemoveMember { .. } => "remove-member",
            Self::TransferOwner { .. } => "transfer-owner",
            Self::TransferWorkOwner { .. } => "transfer-work-owner",
            Self::AttachProject { .. } => "attach-project",
            Self::DetachProject { .. } => "detach-project",
        }
    }

    fn normalize(mut self) -> Result<(String, i64, Self), PgRwError> {
        let check = |mid: &mut String, rev: i64| -> Result<(String, i64), PgRwError> {
            *mid = require_receipt_uuid(mid, INVALID_INPUT_MSG)?;
            if !(0..=MAX_REVISION).contains(&rev) {
                return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
            }
            Ok((mid.clone(), rev))
        };
        let (mid, rev) = match &mut self {
            Self::Rename { mutation_id, expected_revision, name } => {
                let pair = check(mutation_id, *expected_revision)?;
                *name = trim_bounded(name, 1, 20, INVALID_INPUT_MSG)?;
                pair
            }
            Self::Invite { mutation_id, expected_revision, email, role } => {
                let pair = check(mutation_id, *expected_revision)?;
                *email = normalize_email(email)?;
                validate_invitable_role(role)?;
                pair
            }
            Self::RevokeInvite { mutation_id, expected_revision, invitation_id } => {
                let pair = check(mutation_id, *expected_revision)?;
                *invitation_id = require_identity(invitation_id, INVALID_INPUT_MSG)?;
                pair
            }
            Self::ChangeMemberRole { mutation_id, expected_revision, user_id, role } => {
                let pair = check(mutation_id, *expected_revision)?;
                *user_id = require_identity(user_id, INVALID_INPUT_MSG)?;
                validate_invitable_role(role)?;
                pair
            }
            Self::RemoveMember { mutation_id, expected_revision, user_id }
            | Self::TransferOwner { mutation_id, expected_revision, user_id } => {
                let pair = check(mutation_id, *expected_revision)?;
                *user_id = require_identity(user_id, INVALID_INPUT_MSG)?;
                pair
            }
            Self::TransferWorkOwner { mutation_id, expected_revision, project_id, user_id } => {
                let pair = check(mutation_id, *expected_revision)?;
                *project_id = require_identity(project_id, INVALID_INPUT_MSG)?;
                *user_id = require_identity(user_id, INVALID_INPUT_MSG)?;
                pair
            }
            Self::AttachProject { mutation_id, expected_revision, project_id }
            | Self::DetachProject { mutation_id, expected_revision, project_id } => {
                let pair = check(mutation_id, *expected_revision)?;
                *project_id = require_identity(project_id, INVALID_INPUT_MSG)?;
                pair
            }
        };
        Ok((mid, rev, self))
    }
}

fn validate_invitable_role(role: &str) -> Result<(), PgRwError> {
    if matches!(role, "admin" | "member" | "guest") {
        Ok(())
    } else {
        Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()))
    }
}

fn canonical_workspace_request(workspace_id: &str, cmd: &WorkspaceCommand) -> Result<Value, PgRwError> {
    let mut map = match serde_json::to_value(cmd)
        .map_err(|_| PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()))?
    {
        Value::Object(m) => m,
        _ => return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string())),
    };
    map.insert("workspaceId".to_string(), json!(workspace_id));
    Ok(Value::Object(map))
}

async fn apply_command_tx(
    tx: &Transaction<'_>,
    actor: &str,
    ws: &WorkspaceRow,
    cmd: &WorkspaceCommand,
    active_users: &HashSet<String>,
    now_ms: u64,
) -> Result<(String, Map<String, Value>), PgRwError> {
    let ws_id = ws.id.as_str();
    let mut extra = Map::new();
    let needs_policy = matches!(
        cmd,
        WorkspaceCommand::Invite { .. }
            | WorkspaceCommand::AttachProject { .. }
            | WorkspaceCommand::TransferOwner { .. }
    );
    let limits = if needs_policy {
        Some(load_workspace_admission_policy_tx(tx, now_ms).await?)
    } else {
        None
    };
    let target = match cmd {
        WorkspaceCommand::Rename { name, .. } => {
            tx.execute(sql::UPDATE_TEAM_WORKSPACE_NAME_SQL, &[&ws_id, name])
                .await
                .map_err(map_team_workspace_pg_error)?;
            ws_id.to_string()
        }
        WorkspaceCommand::Invite { email, role, .. } => {
            if ws.role != "owner" && role == "admin" {
                return Err(PgRwError::Forbidden(WORKSPACE_ADMIN_OWNER_ONLY_MSG.to_string()));
            }
            if tx
                .query_opt(sql::SELECT_TEAM_MEMBER_BY_EMAIL_SQL, &[&ws_id, email])
                .await
                .map_err(map_team_workspace_pg_error)?
                .is_some()
            {
                return Err(conflict_err(None, WORKSPACE_ALREADY_MEMBER_MSG, None));
            }
            tx.execute(sql::REVOKE_TEAM_CONFLICTING_INVITES_SQL, &[&ws_id, email])
                .await
                .map_err(map_team_workspace_pg_error)?;
            let cap = workspace_capacity_tx(tx, ws_id).await?;
            let max_members = limits
                .as_ref()
                .map_or(FREE_MEMBERS_PER_WORKSPACE, |l| l.members_per_workspace);
            if cap >= max_members {
                return Err(quota_err("members", cap, max_members));
            }
            let token = generate_invite_token()?;
            let token_hash = sha256_hex(token.as_bytes());
            let inv_id = random_uuid_v4();
            let expires_at = format_iso8601_utc(now_ms.saturating_add(INVITE_TTL_MS));
            tx.execute(
                sql::INSERT_TEAM_INVITE_SQL,
                &[&inv_id, &ws_id, email, role, &token_hash, &actor, &expires_at],
            )
            .await
            .map_err(map_team_workspace_pg_error)?;
            extra.insert("invitationId".to_string(), json!(inv_id));
            extra.insert("token".to_string(), json!(token));
            extra.insert("expiresAt".to_string(), json!(expires_at));
            extra.insert("delivery".to_string(), json!("manual-link"));
            inv_id
        }
        WorkspaceCommand::RevokeInvite { invitation_id, .. } => {
            tx.execute(sql::REVOKE_TEAM_INVITE_SQL, &[invitation_id, &ws_id])
                .await
                .map_err(map_team_workspace_pg_error)?;
            invitation_id.clone()
        }
        WorkspaceCommand::ChangeMemberRole { user_id, role, .. } => {
            let member_role: String = tx
                .query_opt(sql::SELECT_TEAM_MEMBER_ROLE_SQL, &[&ws_id, user_id])
                .await
                .map_err(map_team_workspace_pg_error)?
                .ok_or_else(|| PgRwError::NotFound(WORKSPACE_MEMBER_NOT_FOUND_MSG.to_string()))?
                .try_get(0)
                .map_err(decode_err)?;
            if member_role == "owner" {
                return Err(conflict_err(None, WORKSPACE_OWNER_PROTECTED_MSG, None));
            }
            if ws.role != "owner" && (member_role == "admin" || role == "admin") {
                return Err(PgRwError::Forbidden(WORKSPACE_ADMIN_ROLE_OWNER_ONLY_MSG.to_string()));
            }
            tx.execute(sql::UPDATE_TEAM_MEMBER_ROLE_SQL, &[&ws_id, user_id, role])
                .await
                .map_err(map_team_workspace_pg_error)?;
            user_id.clone()
        }
        WorkspaceCommand::RemoveMember { user_id, .. } => {
            let member_role: String = tx
                .query_opt(sql::SELECT_TEAM_MEMBER_ROLE_SQL, &[&ws_id, user_id])
                .await
                .map_err(map_team_workspace_pg_error)?
                .ok_or_else(|| PgRwError::NotFound(WORKSPACE_MEMBER_NOT_FOUND_MSG.to_string()))?
                .try_get(0)
                .map_err(decode_err)?;
            if member_role == "owner" {
                return Err(conflict_err(None, WORKSPACE_OWNER_PROTECTED_MSG, None));
            }
            if user_id != actor && ws.role != "owner" && member_role == "admin" {
                return Err(PgRwError::Forbidden(WORKSPACE_ADMIN_ROLE_OWNER_ONLY_MSG.to_string()));
            }
            tx.execute(sql::DELETE_TEAM_MEMBER_SQL, &[&ws_id, user_id])
                .await
                .map_err(map_team_workspace_pg_error)?;
            user_id.clone()
        }
        WorkspaceCommand::TransferOwner { user_id, .. } => {
            if ws.role != "owner" {
                return Err(PgRwError::Forbidden(WORKSPACE_TRANSFER_OWNER_ONLY_MSG.to_string()));
            }
            if actor == user_id {
                return Err(conflict_err(None, WORKSPACE_ALREADY_OWNER_MSG, None));
            }
            if !active_users.contains(user_id) {
                return Err(PgRwError::Forbidden(INVALID_USER_MSG.to_string()));
            }
            access_tx(tx, user_id, ws_id, false).await?;
            let owned: i64 = tx
                .query_one(sql::COUNT_TEAM_OWNED_SQL, &[user_id])
                .await
                .map_err(map_team_workspace_pg_error)?
                .try_get(0)
                .map_err(decode_err)?;
            let max_owned = limits
                .as_ref()
                .map_or(FREE_OWNED_WORKSPACES, |l| l.owned_workspaces);
            if owned >= max_owned {
                return Err(quota_err("ownedWorkspaces", owned, max_owned));
            }
            tx.execute(sql::UPDATE_TEAM_MEMBER_ROLE_SQL, &[&ws_id, &actor, &"admin"])
                .await
                .map_err(map_team_workspace_pg_error)?;
            tx.execute(sql::UPDATE_TEAM_MEMBER_ROLE_SQL, &[&ws_id, user_id, &"owner"])
                .await
                .map_err(map_team_workspace_pg_error)?;
            tx.execute(sql::UPDATE_TEAM_WORKSPACE_OWNER_SQL, &[&ws_id, user_id])
                .await
                .map_err(map_team_workspace_pg_error)?;
            user_id.clone()
        }
        WorkspaceCommand::TransferWorkOwner { project_id, user_id, .. } => {
            if actor == user_id {
                return Err(conflict_err(None, WORKSPACE_ALREADY_OWNER_MSG, None));
            }
            if !active_users.contains(user_id) {
                return Err(PgRwError::Forbidden(INVALID_USER_MSG.to_string()));
            }
            if tx
                .query_opt(sql::SELECT_TEAM_MEMBER_EXISTS_SQL, &[&ws_id, user_id])
                .await
                .map_err(map_team_workspace_pg_error)?
                .is_none()
            {
                return Err(PgRwError::NotFound(WORKSPACE_RECIPIENT_NOT_MEMBER_MSG.to_string()));
            }
            let work = tx
                .query_opt(sql::LOCK_TEAM_LINKED_WORK_FOR_TRANSFER_SQL, &[project_id, &ws_id])
                .await
                .map_err(map_team_workspace_pg_error)?
                .ok_or_else(|| PgRwError::NotFound(WORKSPACE_WORK_NOT_LINKED_MSG.to_string()))?;
            let work_id: String = work.try_get(0).map_err(decode_err)?;
            let owner_id: String = work.try_get(1).map_err(decode_err)?;
            if owner_id != actor {
                return Err(PgRwError::Forbidden(WORKSPACE_WORK_OWNER_ONLY_MSG.to_string()));
            }
            tx.execute(sql::UPDATE_WORK_OWNER_SQL, &[&work_id, user_id])
                .await
                .map_err(map_team_workspace_pg_error)?;
            tx.execute(sql::DELETE_WORK_COLLABORATOR_SQL, &[&work_id, user_id])
                .await
                .map_err(map_team_workspace_pg_error)?;
            let invitation_id = random_uuid_v4();
            tx.execute(
                sql::UPSERT_PREV_OWNER_COLLABORATOR_ADMIN_SQL,
                &[&work_id, &actor, &invitation_id, user_id],
            )
            .await
            .map_err(map_team_workspace_pg_error)?;
            work_id
        }
        WorkspaceCommand::AttachProject { project_id, .. } => {
            if tx
                .query_opt(sql::SELECT_OWNED_PROJECT_FOR_TEAM_LINK_SQL, &[project_id, &actor])
                .await
                .map_err(map_team_workspace_pg_error)?
                .is_none()
            {
                return Err(PgRwError::NotFound(WORKSPACE_ATTACH_OWNED_ONLY_MSG.to_string()));
            }
            if let Some(link_row) = tx
                .query_opt(sql::SELECT_TEAM_PROJECT_LINK_SQL, &[project_id])
                .await
                .map_err(map_team_workspace_pg_error)?
            {
                let existing_ws: String = link_row.try_get(0).map_err(decode_err)?;
                if existing_ws != ws_id {
                    return Err(conflict_err(None, WORKSPACE_PROJECT_LINKED_OTHER_MSG, None));
                }
            } else {
                let count: i64 = tx
                    .query_one(sql::COUNT_TEAM_PROJECTS_SQL, &[&ws_id])
                    .await
                    .map_err(map_team_workspace_pg_error)?
                    .try_get(0)
                    .map_err(decode_err)?;
                let max_projects = limits
                    .as_ref()
                    .map_or(FREE_PROJECTS_PER_WORKSPACE, |l| l.projects_per_workspace);
                if count >= max_projects {
                    return Err(quota_err("projects", count, max_projects));
                }
                tx.execute(sql::INSERT_TEAM_PROJECT_LINK_SQL, &[project_id, &ws_id, &actor])
                    .await
                    .map_err(map_team_workspace_pg_error)?;
            }
            project_id.clone()
        }
        WorkspaceCommand::DetachProject { project_id, .. } => {
            tx.execute(sql::DELETE_TEAM_PROJECT_LINK_SQL, &[project_id, &ws_id])
                .await
                .map_err(map_team_workspace_pg_error)?;
            project_id.clone()
        }
    };
    Ok((target, extra))
}

pub fn execute_workspace_command(
    pool: &PgRwPool,
    actor_id: &str,
    workspace_id: &str,
    command: WorkspaceCommand,
    now_ms: u64,
) -> Result<Value, PgRwError> {
    let actor = require_actor(actor_id)?;
    let ws_id = require_identity(workspace_id, INVALID_INPUT_MSG)?;
    let (mid, expected_rev, cmd) = command.normalize()?;
    let canonical = canonical_workspace_request(&ws_id, &cmd)?;
    let action = format!("workspace.{}", cmd.type_name());
    let res = pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            begin_team_write_tx(tx).await?;
            let lock_users: Vec<String> = match &cmd {
                WorkspaceCommand::TransferOwner { user_id, .. }
                | WorkspaceCommand::TransferWorkOwner { user_id, .. } => {
                    vec![actor.clone(), user_id.clone()]
                }
                _ => vec![actor.clone()],
            };
            let active_users = lock_active_users_sorted_tx(tx, &lock_users).await?;
            if !active_users.contains(&actor) {
                return Err(PgRwError::Forbidden(INVALID_USER_MSG.to_string()));
            }
            let ws = access_tx(tx, &actor, &ws_id, true).await?;
            let leaving =
                matches!(&cmd, WorkspaceCommand::RemoveMember { user_id, .. } if user_id == &actor);
            let transferring_work = matches!(&cmd, WorkspaceCommand::TransferWorkOwner { .. });
            if !is_workspace_manager(&ws.role) && !leaving && !transferring_work {
                return Err(PgRwError::Forbidden(WORKSPACE_MANAGE_REQUIRED_MSG.to_string()));
            }
            if let Some(replay) = read_receipt_tx(tx, &actor, &mid, &canonical).await? {
                return Ok((replay, None));
            }
            if i64::from(ws.revision) != expected_rev {
                return Err(conflict_err(
                    Some("workspace_revision_conflict"),
                    WORKSPACE_REVISION_CONFLICT_MSG,
                    Some(json!({ "currentRevision": ws.revision })),
                ));
            }
            let (target, extra) =
                apply_command_tx(tx, &actor, &ws, &cmd, &active_users, now_ms).await?;
            let next_rev = ws.revision.saturating_add(1);
            tx.execute(sql::UPDATE_TEAM_WORKSPACE_REVISION_SQL, &[&ws_id, &next_rev])
                .await
                .map_err(map_team_workspace_pg_error)?;
            let mut result_map = Map::new();
            result_map.insert("workspaceId".to_string(), json!(&ws_id));
            result_map.insert("revision".to_string(), json!(next_rev));
            result_map.extend(extra);
            let result = Value::Object(result_map);
            record_mutation_tx(tx, &ws_id, &actor, &mid, &canonical, &result, &action, &target, next_rev)
                .await?;
            verify_owner_constraints_tx(tx).await?;
            let invalidated_work = transferring_work.then_some(target);
            Ok((result, invalidated_work))
        })
    });
    match res {
        Ok((result, invalidated_work)) => {
            if let Some(work_id) = invalidated_work {
                crate::routes::studio_stroke_access::invalidate_work_access(&work_id);
            }
            Ok(result)
        }
        Err(err) => Err(err),
    }
}
