#![forbid(unsafe_code)]
//! `0109`(+`0140` 세계관 회수 로그) 조직 10개 도메인 커맨드 트랜잭션 구현.

use std::collections::HashSet;

use deadpool_postgres::Transaction;
use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};

use crate::crypto::{format_iso8601_utc, random_uuid_v4, sha256_hex};
use crate::pg_rw::{PgRwError, PgRwPool};

use super::super::sql;
use super::super::{
    conflict_err, decode_err, generate_invite_token, normalize_email, quota_err, require_actor,
    require_identity, require_receipt_uuid, trim_bounded, INVALID_INPUT_MSG, INVALID_USER_MSG,
    INVITE_TTL_MS, MAX_REVISION,
};
use super::{
    access_tx, begin_org_write_tx, is_organization_manager, lock_active_users_sorted_tx,
    map_organization_pg_error, org_capacity_tx, organization_role_can, read_receipt_tx,
    record_mutation_tx, validate_org_kind, verify_owner_constraints_tx, OrganizationRow,
    ORG_ADMIN_INVITE_OWNER_ONLY_MSG, ORG_ADMIN_ROLE_OWNER_ONLY_MSG, ORG_ALREADY_MEMBER_MSG,
    ORG_ALREADY_OWNER_MSG, ORG_FREE_LINKED_WORKSPACES_LIMIT, ORG_FREE_MEMBERS_LIMIT,
    ORG_FREE_NOTICES_LIMIT, ORG_FREE_OWNED_LIMIT, ORG_LINK_WORKSPACE_NOT_FOUND_MSG,
    ORG_MEMBER_MANAGE_REQUIRED_MSG, ORG_MEMBER_NOT_FOUND_MSG, ORG_NOTICE_NOT_FOUND_MSG,
    ORG_OWNER_PROTECTED_MSG, ORG_REVISION_CONFLICT_MSG, ORG_ROLE_FORBIDDEN_MSG,
    ORG_TRANSFER_OWNER_ONLY_MSG,
};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "kebab-case", deny_unknown_fields)]
pub enum OrganizationCommand {
    #[serde(rename_all = "camelCase")]
    UpdateProfile {
        mutation_id: String,
        expected_revision: i64,
        name: String,
        kind: String,
        #[serde(default)]
        description: String,
    },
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

impl OrganizationCommand {
    fn type_name(&self) -> &'static str {
        match self {
            Self::UpdateProfile { .. } => "update-profile",
            Self::LinkWorkspace { .. } => "link-workspace",
            Self::UnlinkWorkspace { .. } => "unlink-workspace",
            Self::PostNotice { .. } => "post-notice",
            Self::DeleteNotice { .. } => "delete-notice",
            Self::Invite { .. } => "invite",
            Self::RevokeInvite { .. } => "revoke-invite",
            Self::ChangeMemberRole { .. } => "change-member-role",
            Self::RemoveMember { .. } => "remove-member",
            Self::TransferOwner { .. } => "transfer-owner",
        }
    }

    fn surface_action(&self) -> Option<&'static str> {
        match self {
            Self::UpdateProfile { .. } => Some("edit-profile"),
            Self::LinkWorkspace { .. } | Self::UnlinkWorkspace { .. } => Some("manage-links"),
            Self::PostNotice { .. } | Self::DeleteNotice { .. } => Some("post-notice"),
            _ => None,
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
            Self::UpdateProfile { mutation_id, expected_revision, name, kind, description } => {
                let pair = check(mutation_id, *expected_revision)?;
                *name = trim_bounded(name, 1, 40, INVALID_INPUT_MSG)?;
                validate_org_kind(kind)?;
                *description = trim_bounded(description, 0, 200, INVALID_INPUT_MSG)?;
                pair
            }
            Self::LinkWorkspace { mutation_id, expected_revision, workspace_id }
            | Self::UnlinkWorkspace { mutation_id, expected_revision, workspace_id } => {
                let pair = check(mutation_id, *expected_revision)?;
                *workspace_id = require_identity(workspace_id, INVALID_INPUT_MSG)?;
                pair
            }
            Self::PostNotice { mutation_id, expected_revision, body } => {
                let pair = check(mutation_id, *expected_revision)?;
                *body = trim_bounded(body, 1, 300, INVALID_INPUT_MSG)?;
                pair
            }
            Self::DeleteNotice { mutation_id, expected_revision, notice_id } => {
                let pair = check(mutation_id, *expected_revision)?;
                *notice_id = require_identity(notice_id, INVALID_INPUT_MSG)?;
                pair
            }
            Self::Invite { mutation_id, expected_revision, email, role } => {
                let pair = check(mutation_id, *expected_revision)?;
                *email = normalize_email(email)?;
                validate_org_invitable_role(role)?;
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
                validate_org_invitable_role(role)?;
                pair
            }
            Self::RemoveMember { mutation_id, expected_revision, user_id }
            | Self::TransferOwner { mutation_id, expected_revision, user_id } => {
                let pair = check(mutation_id, *expected_revision)?;
                *user_id = require_identity(user_id, INVALID_INPUT_MSG)?;
                pair
            }
        };
        Ok((mid, rev, self))
    }
}

fn validate_org_invitable_role(role: &str) -> Result<(), PgRwError> {
    if matches!(role, "admin" | "manager" | "member" | "guest") {
        Ok(())
    } else {
        Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()))
    }
}

fn canonical_org_request(
    organization_id: &str,
    cmd: &OrganizationCommand,
) -> Result<Value, PgRwError> {
    let mut map = match serde_json::to_value(cmd)
        .map_err(|_| PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()))?
    {
        Value::Object(m) => m,
        _ => return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string())),
    };
    map.insert("organizationId".to_string(), json!(organization_id));
    Ok(Value::Object(map))
}

pub fn worldview_revocation_summary(member_name: &str) -> String {
    let trimmed = member_name.trim();
    let base = if trimmed.is_empty() { "구성원" } else { trimmed };
    let clamped: String = base.chars().take(240).collect();
    format!("구성원 “{clamped}”의 세계관 접근이 회수됐어요.")
}

async fn revoke_worldview_access_tx(
    tx: &Transaction<'_>,
    org_id: &str,
    actor: &str,
    removed_user_id: &str,
) -> Result<(), PgRwError> {
    let name: String = tx
        .query_opt(sql::SELECT_USER_DISPLAY_NAME_CLIENT_SQL, &[&removed_user_id])
        .await
        .map_err(map_organization_pg_error)?
        .map(|row| row.try_get(0).map_err(decode_err))
        .transpose()?
        .unwrap_or_else(|| "구성원".to_string());
    let summary = worldview_revocation_summary(&name);
    let worldviews = tx
        .query(sql::SELECT_ORG_WORLDVIEW_IDS_SQL, &[&org_id])
        .await
        .map_err(map_organization_pg_error)?;
    for row in worldviews {
        let worldview_id: String = row.try_get(0).map_err(decode_err)?;
        let change_id = random_uuid_v4();
        tx.execute(
            sql::INSERT_ORG_WORLDVIEW_MEMBER_REVOKED_SQL,
            &[&change_id, &worldview_id, &actor, &summary],
        )
        .await
        .map_err(map_organization_pg_error)?;
    }
    Ok(())
}

async fn apply_command_tx(
    tx: &Transaction<'_>,
    actor: &str,
    org: &OrganizationRow,
    cmd: &OrganizationCommand,
    active_users: &HashSet<String>,
    now_ms: u64,
) -> Result<(String, Map<String, Value>), PgRwError> {
    let org_id = org.id.as_str();
    let mut extra = Map::new();
    let target = match cmd {
        OrganizationCommand::UpdateProfile { name, kind, description, .. } => {
            tx.execute(sql::UPDATE_ORG_PROFILE_SQL, &[&org_id, name, kind, description])
                .await
                .map_err(map_organization_pg_error)?;
            org_id.to_string()
        }
        OrganizationCommand::LinkWorkspace { workspace_id, .. } => {
            if tx
                .query_opt(sql::SELECT_TEAM_MEMBER_EXISTS_SQL, &[workspace_id, &actor])
                .await
                .map_err(map_organization_pg_error)?
                .is_none()
            {
                return Err(PgRwError::NotFound(ORG_LINK_WORKSPACE_NOT_FOUND_MSG.to_string()));
            }
            if tx
                .query_opt(sql::SELECT_ORG_LINK_EXISTS_SQL, &[&org_id, workspace_id])
                .await
                .map_err(map_organization_pg_error)?
                .is_none()
            {
                let count: i64 = tx
                    .query_one(sql::COUNT_ORG_LINKS_SQL, &[&org_id])
                    .await
                    .map_err(map_organization_pg_error)?
                    .try_get(0)
                    .map_err(decode_err)?;
                if count >= ORG_FREE_LINKED_WORKSPACES_LIMIT {
                    return Err(quota_err(
                        "linkedWorkspaces",
                        count,
                        ORG_FREE_LINKED_WORKSPACES_LIMIT,
                    ));
                }
                tx.execute(sql::INSERT_ORG_LINK_SQL, &[&org_id, workspace_id, &actor])
                    .await
                    .map_err(map_organization_pg_error)?;
            }
            workspace_id.clone()
        }
        OrganizationCommand::UnlinkWorkspace { workspace_id, .. } => {
            tx.execute(sql::DELETE_ORG_LINK_SQL, &[&org_id, workspace_id])
                .await
                .map_err(map_organization_pg_error)?;
            workspace_id.clone()
        }
        OrganizationCommand::PostNotice { body, .. } => {
            let count: i64 = tx
                .query_one(sql::COUNT_ORG_NOTICES_SQL, &[&org_id])
                .await
                .map_err(map_organization_pg_error)?
                .try_get(0)
                .map_err(decode_err)?;
            if count >= ORG_FREE_NOTICES_LIMIT {
                return Err(quota_err("notices", count, ORG_FREE_NOTICES_LIMIT));
            }
            let notice_id = random_uuid_v4();
            tx.execute(sql::INSERT_ORG_NOTICE_SQL, &[&notice_id, &org_id, &actor, body])
                .await
                .map_err(map_organization_pg_error)?;
            extra.insert("noticeId".to_string(), json!(notice_id));
            notice_id
        }
        OrganizationCommand::DeleteNotice { notice_id, .. } => {
            let removed = tx
                .execute(sql::DELETE_ORG_NOTICE_SQL, &[notice_id, &org_id])
                .await
                .map_err(map_organization_pg_error)?;
            if removed == 0 {
                return Err(PgRwError::NotFound(ORG_NOTICE_NOT_FOUND_MSG.to_string()));
            }
            notice_id.clone()
        }
        OrganizationCommand::Invite { email, role, .. } => {
            if org.role != "owner" && role == "admin" {
                return Err(PgRwError::Forbidden(ORG_ADMIN_INVITE_OWNER_ONLY_MSG.to_string()));
            }
            if tx
                .query_opt(sql::SELECT_ORG_MEMBER_BY_EMAIL_SQL, &[&org_id, email])
                .await
                .map_err(map_organization_pg_error)?
                .is_some()
            {
                return Err(conflict_err(None, ORG_ALREADY_MEMBER_MSG, None));
            }
            tx.execute(sql::REVOKE_ORG_CONFLICTING_INVITES_SQL, &[&org_id, email])
                .await
                .map_err(map_organization_pg_error)?;
            let cap = org_capacity_tx(tx, org_id).await?;
            if cap >= ORG_FREE_MEMBERS_LIMIT {
                return Err(quota_err("members", cap, ORG_FREE_MEMBERS_LIMIT));
            }
            let token = generate_invite_token()?;
            let token_hash = sha256_hex(token.as_bytes());
            let inv_id = random_uuid_v4();
            let expires_at = format_iso8601_utc(now_ms.saturating_add(INVITE_TTL_MS));
            tx.execute(
                sql::INSERT_ORG_INVITE_SQL,
                &[&inv_id, &org_id, email, role, &token_hash, &actor, &expires_at],
            )
            .await
            .map_err(map_organization_pg_error)?;
            extra.insert("invitationId".to_string(), json!(inv_id));
            extra.insert("token".to_string(), json!(token));
            extra.insert("expiresAt".to_string(), json!(expires_at));
            extra.insert("delivery".to_string(), json!("manual-link"));
            inv_id
        }
        OrganizationCommand::RevokeInvite { invitation_id, .. } => {
            tx.execute(sql::REVOKE_ORG_INVITE_SQL, &[invitation_id, &org_id])
                .await
                .map_err(map_organization_pg_error)?;
            invitation_id.clone()
        }
        OrganizationCommand::ChangeMemberRole { user_id, role, .. } => {
            let member_role: String = tx
                .query_opt(sql::SELECT_ORG_MEMBER_ROLE_SQL, &[&org_id, user_id])
                .await
                .map_err(map_organization_pg_error)?
                .ok_or_else(|| PgRwError::NotFound(ORG_MEMBER_NOT_FOUND_MSG.to_string()))?
                .try_get(0)
                .map_err(decode_err)?;
            if member_role == "owner" {
                return Err(conflict_err(None, ORG_OWNER_PROTECTED_MSG, None));
            }
            if org.role != "owner" && (member_role == "admin" || role == "admin") {
                return Err(PgRwError::Forbidden(ORG_ADMIN_ROLE_OWNER_ONLY_MSG.to_string()));
            }
            tx.execute(sql::UPDATE_ORG_MEMBER_ROLE_SQL, &[&org_id, user_id, role])
                .await
                .map_err(map_organization_pg_error)?;
            user_id.clone()
        }
        OrganizationCommand::RemoveMember { user_id, .. } => {
            let member_role: String = tx
                .query_opt(sql::SELECT_ORG_MEMBER_ROLE_SQL, &[&org_id, user_id])
                .await
                .map_err(map_organization_pg_error)?
                .ok_or_else(|| PgRwError::NotFound(ORG_MEMBER_NOT_FOUND_MSG.to_string()))?
                .try_get(0)
                .map_err(decode_err)?;
            if member_role == "owner" {
                return Err(conflict_err(None, ORG_OWNER_PROTECTED_MSG, None));
            }
            if user_id != actor && org.role != "owner" && member_role == "admin" {
                return Err(PgRwError::Forbidden(ORG_ADMIN_ROLE_OWNER_ONLY_MSG.to_string()));
            }
            tx.execute(sql::DELETE_ORG_MEMBER_SQL, &[&org_id, user_id])
                .await
                .map_err(map_organization_pg_error)?;
            revoke_worldview_access_tx(tx, org_id, actor, user_id).await?;
            user_id.clone()
        }
        OrganizationCommand::TransferOwner { user_id, .. } => {
            if org.role != "owner" {
                return Err(PgRwError::Forbidden(ORG_TRANSFER_OWNER_ONLY_MSG.to_string()));
            }
            if actor == user_id {
                return Err(conflict_err(None, ORG_ALREADY_OWNER_MSG, None));
            }
            if !active_users.contains(user_id) {
                return Err(PgRwError::Forbidden(INVALID_USER_MSG.to_string()));
            }
            access_tx(tx, user_id, org_id, false).await?;
            let owned: i64 = tx
                .query_one(sql::COUNT_ORG_OWNED_SQL, &[user_id])
                .await
                .map_err(map_organization_pg_error)?
                .try_get(0)
                .map_err(decode_err)?;
            if owned >= ORG_FREE_OWNED_LIMIT {
                return Err(quota_err("ownedOrganizations", owned, ORG_FREE_OWNED_LIMIT));
            }
            tx.execute(sql::UPDATE_ORG_MEMBER_ROLE_SQL, &[&org_id, &actor, &"admin"])
                .await
                .map_err(map_organization_pg_error)?;
            tx.execute(sql::UPDATE_ORG_MEMBER_ROLE_SQL, &[&org_id, user_id, &"owner"])
                .await
                .map_err(map_organization_pg_error)?;
            tx.execute(sql::UPDATE_ORG_OWNER_SQL, &[&org_id, user_id])
                .await
                .map_err(map_organization_pg_error)?;
            user_id.clone()
        }
    };
    Ok((target, extra))
}

pub fn execute_organization_command(
    pool: &PgRwPool,
    actor_id: &str,
    organization_id: &str,
    command: OrganizationCommand,
    now_ms: u64,
) -> Result<Value, PgRwError> {
    let actor = require_actor(actor_id)?;
    let org_id = require_identity(organization_id, INVALID_INPUT_MSG)?;
    let (mid, expected_rev, cmd) = command.normalize()?;
    let canonical = canonical_org_request(&org_id, &cmd)?;
    let action = format!("organization.{}", cmd.type_name());
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            begin_org_write_tx(tx).await?;
            let lock_users: Vec<String> = match &cmd {
                OrganizationCommand::TransferOwner { user_id, .. } => {
                    vec![actor.clone(), user_id.clone()]
                }
                _ => vec![actor.clone()],
            };
            let active_users = lock_active_users_sorted_tx(tx, &lock_users).await?;
            if !active_users.contains(&actor) {
                return Err(PgRwError::Forbidden(INVALID_USER_MSG.to_string()));
            }
            let org = access_tx(tx, &actor, &org_id, true).await?;
            let leaving =
                matches!(&cmd, OrganizationCommand::RemoveMember { user_id, .. } if user_id == &actor);
            if let Some(surface) = cmd.surface_action() {
                if !organization_role_can(&org.role, surface) {
                    return Err(PgRwError::Forbidden(ORG_ROLE_FORBIDDEN_MSG.to_string()));
                }
            } else if !leaving && !is_organization_manager(&org.role) {
                return Err(PgRwError::Forbidden(ORG_MEMBER_MANAGE_REQUIRED_MSG.to_string()));
            }
            if let Some(replay) = read_receipt_tx(tx, &actor, &mid, &canonical).await? {
                return Ok(replay);
            }
            if i64::from(org.revision) != expected_rev {
                return Err(conflict_err(
                    Some("organization_revision_conflict"),
                    ORG_REVISION_CONFLICT_MSG,
                    Some(json!({ "currentRevision": org.revision })),
                ));
            }
            let (target, extra) =
                apply_command_tx(tx, &actor, &org, &cmd, &active_users, now_ms).await?;
            let next_rev = org.revision.saturating_add(1);
            tx.execute(sql::UPDATE_ORG_REVISION_SQL, &[&org_id, &next_rev])
                .await
                .map_err(map_organization_pg_error)?;
            let mut result_map = Map::new();
            result_map.insert("organizationId".to_string(), json!(&org_id));
            result_map.insert("revision".to_string(), json!(next_rev));
            result_map.extend(extra);
            let result = Value::Object(result_map);
            record_mutation_tx(tx, &org_id, &actor, &mid, &canonical, &result, &action, &target, next_rev)
                .await?;
            verify_owner_constraints_tx(tx).await?;
            Ok(result)
        })
    })
}
