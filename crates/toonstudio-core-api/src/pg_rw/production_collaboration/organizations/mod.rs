#![forbid(unsafe_code)]
//! `0109`(+`0140` 세계관 회수 로그) 조직 6개 라우트 PG17 직접 읽기/쓰기 저장소.

pub mod commands;

pub use commands::*;

use deadpool_postgres::Transaction;
use serde_json::{json, Value};
use tokio_postgres::Row;

use crate::crypto::{random_uuid_v4, sha256_hex};
use crate::pg_rw::{PgRwClient, PgRwError, PgRwPool};

use super::sql;
use super::{
    acquire_advisory_xact_lock, conflict_err, decode_err, is_valid_invite_token,
    map_prod_pg_error, map_prod_sqlstate, quota_err, request_sha256_digest, require_actor,
    require_identity, require_receipt_uuid, set_lock_timeout_tx, strip_secret_fields, trim_bounded,
    ADV_LOCK_ORG, IDEMPOTENCY_CONFLICT_MSG, INVALID_INPUT_MSG, INVALID_USER_MSG,
    ORG_OWNER_INVARIANT_MSG, ORG_OWNER_TRIGGER_MARKER,
};

pub const ORG_FREE_OWNED_LIMIT: i64 = 3;
pub const ORG_FREE_MEMBERS_LIMIT: i64 = 50;
pub const ORG_FREE_LINKED_WORKSPACES_LIMIT: i64 = 30;
pub const ORG_FREE_NOTICES_LIMIT: i64 = 100;

pub const ORG_NOT_FOUND_MSG: &str = "접근 가능한 조직이 없어요.";
pub const ORG_ROLE_FORBIDDEN_MSG: &str = "조직 역할 권한이 부족해요.";
pub const ORG_MEMBER_MANAGE_REQUIRED_MSG: &str = "구성원 관리 권한이 필요해요.";
pub const ORG_REVISION_CONFLICT_MSG: &str = "다른 변경이 있어요. 새로고침 후 다시 확인해주세요.";
pub const ORG_LINK_WORKSPACE_NOT_FOUND_MSG: &str = "연결할 수 있는 팀이 없어요.";
pub const ORG_NOTICE_NOT_FOUND_MSG: &str = "공지를 찾을 수 없어요.";
pub const ORG_ADMIN_INVITE_OWNER_ONLY_MSG: &str = "운영 관리자 초대는 대표만 할 수 있어요.";
pub const ORG_ADMIN_ROLE_OWNER_ONLY_MSG: &str = "운영 관리자 권한 변경은 대표만 할 수 있어요.";
pub const ORG_ALREADY_MEMBER_MSG: &str = "이미 참여한 구성원이에요.";
pub const ORG_MEMBER_NOT_FOUND_MSG: &str = "구성원을 찾을 수 없어요.";
pub const ORG_OWNER_PROTECTED_MSG: &str = "대표 권한을 먼저 이전해주세요.";
pub const ORG_TRANSFER_OWNER_ONLY_MSG: &str = "대표만 이전할 수 있어요.";
pub const ORG_ALREADY_OWNER_MSG: &str = "현재 대표예요.";
pub const ORG_INVITE_EMAIL_VERIFY_MSG: &str = "초대받은 이메일의 인증이 필요해요.";
pub const ORG_INVITE_NOT_FOUND_MSG: &str =
    "사용 가능한 초대가 없어요. 초대받은 이메일로 로그인해주세요.";
pub const ORG_INVITE_USED_MSG: &str = "이미 사용된 초대예요.";

pub fn is_organization_manager(role: &str) -> bool {
    matches!(role, "owner" | "admin")
}

pub fn organization_role_can(role: &str, action: &str) -> bool {
    match action {
        "edit-profile" | "manage-links" => matches!(role, "owner" | "admin"),
        "post-notice" => matches!(role, "owner" | "admin" | "manager"),
        "view-rollup" => matches!(role, "owner" | "admin" | "manager" | "member"),
        _ => false,
    }
}

pub(super) fn validate_org_kind(kind: &str) -> Result<(), PgRwError> {
    if matches!(kind, "company" | "studio" | "team-circle") {
        Ok(())
    } else {
        Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()))
    }
}

/// `check_production_organization_owner()`(`23514`) 지연 트리거를 명시적으로 매핑한다.
pub fn map_organization_pg_error(err: tokio_postgres::Error) -> PgRwError {
    if let Some(db_err) = err.as_db_error() {
        if db_err.code().code() == "23514"
            && db_err
                .message()
                .to_ascii_lowercase()
                .contains(ORG_OWNER_TRIGGER_MARKER)
        {
            return conflict_err(
                Some("organization_owner_invariant"),
                ORG_OWNER_INVARIANT_MSG,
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
pub(super) struct OrganizationRow {
    pub(super) id: String,
    pub(super) revision: i32,
    pub(super) role: String,
}

fn org_summary_from_row(row: &Row) -> Result<(String, Value), PgRwError> {
    let role: String = row.try_get(8).map_err(decode_err)?;
    let pending_raw: i64 = row.try_get(10).map_err(decode_err)?;
    let links_raw: i64 = row.try_get(11).map_err(decode_err)?;
    let summary = json!({
        "id": row.try_get::<_, String>(0).map_err(decode_err)?,
        "name": row.try_get::<_, String>(1).map_err(decode_err)?,
        "kind": row.try_get::<_, String>(2).map_err(decode_err)?,
        "description": row.try_get::<_, String>(3).map_err(decode_err)?,
        "ownerUserId": row.try_get::<_, String>(4).map_err(decode_err)?,
        "revision": row.try_get::<_, i32>(5).map_err(decode_err)?,
        "role": &role,
        "createdAt": row.try_get::<_, String>(6).map_err(decode_err)?,
        "updatedAt": row.try_get::<_, String>(7).map_err(decode_err)?,
        "memberCount": row.try_get::<_, i64>(9).map_err(decode_err)?,
        "pendingInvites": if is_organization_manager(&role) { pending_raw } else { 0 },
        "linkedWorkspaceCount": if role == "guest" { 0 } else { links_raw },
    });
    Ok((role, summary))
}

async fn active_user_client(client: &PgRwClient<'_>, actor: &str) -> Result<ActiveUser, PgRwError> {
    let row = client
        .query_opt(sql::SELECT_ACTIVE_USER_CLIENT_SQL, &[&actor])
        .await
        .map_err(map_organization_pg_error)?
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
    // 잠금 순서 DAG: user(id ASC FOR SHARE) -> organization
    let rows = tx
        .query(sql::SELECT_ACTIVE_USERS_FOR_SHARE_SQL, &[&ids])
        .await
        .map_err(map_organization_pg_error)?;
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
        .map_err(map_organization_pg_error)?
        .ok_or_else(|| PgRwError::Forbidden(INVALID_USER_MSG.to_string()))?;
    Ok(ActiveUser {
        email: row.try_get(1).map_err(decode_err)?,
        email_verified: row.try_get(2).map_err(decode_err)?,
    })
}

pub(super) async fn access_tx(
    tx: &Transaction<'_>,
    actor: &str,
    organization_id: &str,
    for_update: bool,
) -> Result<OrganizationRow, PgRwError> {
    let query = if for_update {
        sql::SELECT_ORG_FOR_UPDATE_SQL
    } else {
        sql::SELECT_ORG_FOR_SHARE_SQL
    };
    let row = tx
        .query_opt(query, &[&actor, &organization_id])
        .await
        .map_err(map_organization_pg_error)?
        .ok_or_else(|| PgRwError::NotFound(ORG_NOT_FOUND_MSG.to_string()))?;
    Ok(OrganizationRow {
        id: row.try_get(0).map_err(decode_err)?,
        revision: row.try_get(5).map_err(decode_err)?,
        role: row.try_get(8).map_err(decode_err)?,
    })
}

pub(super) async fn begin_org_write_tx(tx: &Transaction<'_>) -> Result<(), PgRwError> {
    set_lock_timeout_tx(tx).await?;
    acquire_advisory_xact_lock(tx, ADV_LOCK_ORG).await
}

pub(super) async fn verify_owner_constraints_tx(tx: &Transaction<'_>) -> Result<(), PgRwError> {
    tx.batch_execute(sql::SET_ORG_OWNER_CONSTRAINTS_IMMEDIATE_SQL)
        .await
        .map_err(map_organization_pg_error)
}

pub(super) async fn read_receipt_tx(
    tx: &Transaction<'_>,
    actor: &str,
    mutation_id: &str,
    canonical: &Value,
) -> Result<Option<Value>, PgRwError> {
    let Some(row) = tx
        .query_opt(sql::SELECT_ORG_RECEIPT_SQL, &[&actor, &mutation_id])
        .await
        .map_err(map_organization_pg_error)?
    else {
        return Ok(None);
    };
    let saved_digest: String = row.try_get(0).map_err(decode_err)?;
    let saved_response: Value = row.try_get(1).map_err(decode_err)?;
    let org_id: String = row.try_get(2).map_err(decode_err)?;
    access_tx(tx, actor, &org_id, false).await?;
    if saved_digest != request_sha256_digest(canonical) {
        return Err(conflict_err(Some("idempotency_key_reuse"), IDEMPOTENCY_CONFLICT_MSG, None));
    }
    Ok(Some(strip_secret_fields(&saved_response)))
}

#[allow(clippy::too_many_arguments)]
pub(super) async fn record_mutation_tx(
    tx: &Transaction<'_>,
    org_id: &str,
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
        sql::INSERT_ORG_RECEIPT_SQL,
        &[&actor, &mutation_id, &org_id, &digest, &safe_response],
    )
    .await
    .map_err(map_organization_pg_error)?;
    tx.execute(
        sql::INSERT_ORG_AUDIT_SQL,
        &[&org_id, &actor, &action, &target_id, &revision],
    )
    .await
    .map_err(map_organization_pg_error)?;
    Ok(())
}

pub(super) async fn org_capacity_tx(tx: &Transaction<'_>, org_id: &str) -> Result<i64, PgRwError> {
    tx.query_one(sql::COUNT_ORG_CAPACITY_SQL, &[&org_id])
        .await
        .map_err(map_organization_pg_error)?
        .try_get(0)
        .map_err(decode_err)
}

// ── 비잠금 읽기 API (`with_query_client`) ────────────────────────────────────

pub fn list_organizations(pool: &PgRwPool, actor_id: &str) -> Result<Value, PgRwError> {
    let actor = require_actor(actor_id)?;
    pool.with_query_client(move |client| {
        Box::pin(async move {
            active_user_client(&client, &actor).await?;
            let rows = client
                .query(sql::LIST_ORGS_CLIENT_SQL, &[&actor])
                .await
                .map_err(map_organization_pg_error)?;
            let mut organizations = Vec::with_capacity(rows.len());
            for row in rows {
                let (_, summary) = org_summary_from_row(&row)?;
                organizations.push(summary);
            }
            Ok(json!({ "organizations": organizations }))
        })
    })
}

pub fn detail_organization(
    pool: &PgRwPool,
    actor_id: &str,
    organization_id: &str,
) -> Result<Value, PgRwError> {
    let actor = require_actor(actor_id)?;
    let org_id = require_identity(organization_id, INVALID_INPUT_MSG)?;
    pool.with_query_client(move |client| {
        Box::pin(async move {
            active_user_client(&client, &actor).await?;
            let org_row = client
                .query_opt(sql::SELECT_ORG_CLIENT_SQL, &[&actor, &org_id])
                .await
                .map_err(map_organization_pg_error)?
                .ok_or_else(|| PgRwError::NotFound(ORG_NOT_FOUND_MSG.to_string()))?;
            let (role, summary) = org_summary_from_row(&org_row)?;
            let can_view = organization_role_can(&role, "view-rollup");
            let members = if !can_view {
                Vec::new()
            } else {
                let rows = client
                    .query(sql::LIST_ORG_MEMBERS_CLIENT_SQL, &[&org_id])
                    .await
                    .map_err(map_organization_pg_error)?;
                let mut list = Vec::with_capacity(rows.len());
                for row in rows {
                    list.push(json!({
                        "userId": row.try_get::<_, String>(0).map_err(decode_err)?,
                        "displayName": row.try_get::<_, String>(1).map_err(decode_err)?,
                        "role": row.try_get::<_, String>(2).map_err(decode_err)?,
                        "joinedAt": row.try_get::<_, String>(3).map_err(decode_err)?,
                    }));
                }
                list
            };
            let invites = if !is_organization_manager(&role) {
                Vec::new()
            } else {
                let rows = client
                    .query(sql::LIST_ORG_PENDING_INVITES_CLIENT_SQL, &[&org_id])
                    .await
                    .map_err(map_organization_pg_error)?;
                let mut list = Vec::with_capacity(rows.len());
                for row in rows {
                    list.push(json!({
                        "id": row.try_get::<_, String>(0).map_err(decode_err)?,
                        "email": row.try_get::<_, String>(1).map_err(decode_err)?,
                        "role": row.try_get::<_, String>(2).map_err(decode_err)?,
                        "expiresAt": row.try_get::<_, String>(3).map_err(decode_err)?,
                    }));
                }
                list
            };
            let notices = if !can_view {
                Vec::new()
            } else {
                let rows = client
                    .query(sql::LIST_ORG_NOTICES_CLIENT_SQL, &[&org_id, &ORG_FREE_NOTICES_LIMIT])
                    .await
                    .map_err(map_organization_pg_error)?;
                let mut list = Vec::with_capacity(rows.len());
                for row in rows {
                    list.push(json!({
                        "id": row.try_get::<_, String>(0).map_err(decode_err)?,
                        "body": row.try_get::<_, String>(1).map_err(decode_err)?,
                        "authorName": row.try_get::<_, String>(2).map_err(decode_err)?,
                        "createdAt": row.try_get::<_, String>(3).map_err(decode_err)?,
                    }));
                }
                list
            };
            let linked_workspace_ids = if !can_view {
                Vec::new()
            } else {
                let rows = client
                    .query(sql::LIST_ORG_LINKS_CLIENT_SQL, &[&org_id])
                    .await
                    .map_err(map_organization_pg_error)?;
                let mut list = Vec::with_capacity(rows.len());
                for row in rows {
                    list.push(row.try_get::<_, String>(0).map_err(decode_err)?);
                }
                list
            };
            Ok(json!({
                "organization": summary,
                "members": members,
                "invites": invites,
                "notices": notices,
                "linkedWorkspaceIds": linked_workspace_ids,
            }))
        })
    })
}

pub fn preview_organization_invite(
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
                return Err(PgRwError::Forbidden(ORG_INVITE_EMAIL_VERIFY_MSG.to_string()));
            };
            let row = client
                .query_opt(sql::PREVIEW_ORG_INVITE_CLIENT_SQL, &[&token_hash, &actor])
                .await
                .map_err(map_organization_pg_error)?
                .ok_or_else(|| PgRwError::NotFound(ORG_INVITE_NOT_FOUND_MSG.to_string()))?;
            let inv_email: String = row.try_get(1).map_err(decode_err)?;
            if inv_email != user_email.trim().to_ascii_lowercase() {
                return Err(PgRwError::NotFound(ORG_INVITE_NOT_FOUND_MSG.to_string()));
            }
            Ok(json!({
                "organizationId": row.try_get::<_, String>(0).map_err(decode_err)?,
                "organizationName": row.try_get::<_, String>(5).map_err(decode_err)?,
                "kind": row.try_get::<_, String>(6).map_err(decode_err)?,
                "role": row.try_get::<_, String>(2).map_err(decode_err)?,
                "inviterName": row.try_get::<_, String>(7).map_err(decode_err)?,
                "expiresAt": row.try_get::<_, String>(4).map_err(decode_err)?,
                "alreadyAccepted": row.try_get::<_, bool>(3).map_err(decode_err)?,
                "alreadyMember": row.try_get::<_, bool>(8).map_err(decode_err)?,
            }))
        })
    })
}

// ── 트랜잭션 쓰기 API (`with_rw_tx`, 자문 잠금 `(173205, 1102)`) ─────────────

pub fn create_organization(
    pool: &PgRwPool,
    actor_id: &str,
    name: &str,
    kind: &str,
    description: &str,
    mutation_id: &str,
) -> Result<Value, PgRwError> {
    let actor = require_actor(actor_id)?;
    let org_name = trim_bounded(name, 1, 40, INVALID_INPUT_MSG)?;
    validate_org_kind(kind)?;
    let org_kind = kind.to_string();
    let org_desc = trim_bounded(description, 0, 200, INVALID_INPUT_MSG)?;
    let mid = require_receipt_uuid(mutation_id, INVALID_INPUT_MSG)?;
    let canonical = json!({
        "type": "create", "name": &org_name, "kind": &org_kind,
        "description": &org_desc, "mutationId": &mid,
    });
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            begin_org_write_tx(tx).await?;
            active_user_tx(tx, &actor).await?;
            if let Some(replay) = read_receipt_tx(tx, &actor, &mid, &canonical).await? {
                return Ok(replay);
            }
            let owned: i64 = tx
                .query_one(sql::COUNT_ORG_OWNED_SQL, &[&actor])
                .await
                .map_err(map_organization_pg_error)?
                .try_get(0)
                .map_err(decode_err)?;
            if owned >= ORG_FREE_OWNED_LIMIT {
                return Err(quota_err("ownedOrganizations", owned, ORG_FREE_OWNED_LIMIT));
            }
            let id = random_uuid_v4();
            tx.execute(sql::INSERT_ORG_SQL, &[&id, &org_name, &org_kind, &org_desc, &actor])
                .await
                .map_err(map_organization_pg_error)?;
            tx.execute(sql::INSERT_ORG_MEMBER_SQL, &[&id, &actor, &"owner"])
                .await
                .map_err(map_organization_pg_error)?;
            let result = json!({ "organizationId": &id, "revision": 0 });
            record_mutation_tx(tx, &id, &actor, &mid, &canonical, &result, "organization.created", &id, 0).await?;
            verify_owner_constraints_tx(tx).await?;
            Ok(result)
        })
    })
}

pub fn accept_organization_invite(
    pool: &PgRwPool,
    actor_id: &str,
    token: &str,
    mutation_id: &str,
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
            begin_org_write_tx(tx).await?;
            let user = active_user_tx(tx, &actor).await?;
            let Some(user_email) = user.email.filter(|_| user.email_verified) else {
                return Err(PgRwError::Forbidden(ORG_INVITE_EMAIL_VERIFY_MSG.to_string()));
            };
            if let Some(replay) = read_receipt_tx(tx, &actor, &mid, &canonical).await? {
                return Ok(replay);
            }
            let inv = tx
                .query_opt(sql::SELECT_ORG_INVITE_FOR_ACCEPT_SQL, &[&token_hash])
                .await
                .map_err(map_organization_pg_error)?
                .ok_or_else(|| PgRwError::NotFound(ORG_INVITE_NOT_FOUND_MSG.to_string()))?;
            let inv_id: String = inv.try_get(0).map_err(decode_err)?;
            let org_id: String = inv.try_get(1).map_err(decode_err)?;
            let inv_email: String = inv.try_get(2).map_err(decode_err)?;
            let inv_role: String = inv.try_get(3).map_err(decode_err)?;
            let was_accepted: bool = inv.try_get(4).map_err(decode_err)?;
            if inv_email != user_email.trim().to_ascii_lowercase() {
                return Err(PgRwError::NotFound(ORG_INVITE_NOT_FOUND_MSG.to_string()));
            }
            let org_rev: i32 = tx
                .query_opt(sql::SELECT_ORG_REVISION_FOR_UPDATE_SQL, &[&org_id])
                .await
                .map_err(map_organization_pg_error)?
                .ok_or_else(|| PgRwError::NotFound("사용 가능한 초대가 없어요.".to_string()))?
                .try_get(0)
                .map_err(decode_err)?;
            let is_member = tx
                .query_opt(sql::SELECT_ORG_MEMBER_EXISTS_SQL, &[&org_id, &actor])
                .await
                .map_err(map_organization_pg_error)?
                .is_some();
            if was_accepted && !is_member {
                return Err(PgRwError::NotFound(ORG_INVITE_USED_MSG.to_string()));
            }
            if !is_member {
                let cap = org_capacity_tx(tx, &org_id).await?;
                if cap > ORG_FREE_MEMBERS_LIMIT {
                    return Err(quota_err("members", cap, ORG_FREE_MEMBERS_LIMIT));
                }
                tx.execute(sql::INSERT_ORG_MEMBER_SQL, &[&org_id, &actor, &inv_role])
                    .await
                    .map_err(map_organization_pg_error)?;
            }
            tx.execute(sql::MARK_ORG_INVITE_ACCEPTED_SQL, &[&inv_id])
                .await
                .map_err(map_organization_pg_error)?;
            let next_rev = org_rev.saturating_add(i32::from(!was_accepted));
            tx.execute(sql::UPDATE_ORG_REVISION_SQL, &[&org_id, &next_rev])
                .await
                .map_err(map_organization_pg_error)?;
            let result = json!({ "organizationId": &org_id, "revision": next_rev });
            record_mutation_tx(
                tx, &org_id, &actor, &mid, &canonical, &result,
                "organization.invite-accepted", &inv_id, next_rev,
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
        assert_no_token_hash_projection,
    };
    use super::*;

    #[test]
    fn advisory_lock_owner_trigger_role_matrix_and_secret_stripping_hold() {
        assert_eq!(ADV_LOCK_ORG, (173_205, 1102));
        assert_eq!(
            map_prod_sqlstate("23514", Some(ORG_OWNER_TRIGGER_MARKER)),
            conflict_err(Some("organization_owner_invariant"), ORG_OWNER_INVARIANT_MSG, None)
        );
        assert!(organization_role_can("owner", "edit-profile"));
        assert!(organization_role_can("admin", "manage-links"));
        assert!(!organization_role_can("manager", "manage-links"));
        assert!(organization_role_can("manager", "post-notice"));
        assert!(organization_role_can("member", "view-rollup"));
        assert!(!organization_role_can("guest", "view-rollup"));
        assert!(!is_organization_manager("manager"));
        let stripped = strip_secret_fields(&json!({
            "organizationId": "org-1", "revision": 1, "invitationId": "inv-1",
            "token": "raw-invite-secret", "token_hash": "deadbeef"
        }));
        assert_eq!(
            stripped,
            json!({ "organizationId": "org-1", "revision": 1, "invitationId": "inv-1" })
        );
        assert!(worldview_revocation_summary(&"가".repeat(400)).chars().count() <= 300);
    }

    #[test]
    fn org_sql_keeps_reads_lock_free_and_hides_token_hash() {
        for ro in [
            sql::LIST_ORGS_CLIENT_SQL,
            sql::SELECT_ORG_CLIENT_SQL,
            sql::LIST_ORG_MEMBERS_CLIENT_SQL,
            sql::LIST_ORG_PENDING_INVITES_CLIENT_SQL,
            sql::LIST_ORG_NOTICES_CLIENT_SQL,
            sql::LIST_ORG_LINKS_CLIENT_SQL,
            sql::PREVIEW_ORG_INVITE_CLIENT_SQL,
        ] {
            assert_no_runtime_ddl(ro);
            assert_lock_free_read_sql(ro);
            assert_no_naive_timestamp_cast(ro);
            assert_no_token_hash_projection(ro);
        }
        assert_no_runtime_ddl(sql::SET_ORG_OWNER_CONSTRAINTS_IMMEDIATE_SQL);
        assert_no_token_hash_projection(sql::SELECT_ORG_INVITE_FOR_ACCEPT_SQL);
    }
}
