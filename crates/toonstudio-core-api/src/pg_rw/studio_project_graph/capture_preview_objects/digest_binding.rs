#![forbid(unsafe_code)]
//! 고정 검수 공유·납품 매니저 권한 다이제스트 및 수신자 바인딩 조회.

use serde_json::{json, Value};

use super::{
    RecipientBindingInfo, SELECT_MANAGER_DIGEST_RO_SQL, SELECT_RECIPIENT_BINDING_RO_SQL,
};
use crate::pg_rw::studio_project_graph::capture_attestation::canonical_sha256_pg;
use crate::pg_rw::studio_project_graph::{
    decode_err, map_graph_pg_error, require_id, require_user_401, resolve_collaboration_access,
    FORBIDDEN_MSG, MAX_IDENTIFIER_CHARS,
};
use crate::pg_rw::{PgRwClient, PgRwError, PgRwPool};

pub(crate) async fn compute_manager_digest_on_client(
    client: &PgRwClient<'_>,
    actor_id: &str,
    work_id: &str,
) -> Result<Option<String>, PgRwError> {
    let Some(row) = client
        .query_opt(SELECT_MANAGER_DIGEST_RO_SQL, &[&work_id, &actor_id])
        .await
        .map_err(map_graph_pg_error)?
    else {
        return Ok(None);
    };
    let owner: String = row.try_get(0).map_err(decode_err)?;
    let user_status: String = row.try_get(1).map_err(decode_err)?;
    let session_version: i32 = row.try_get(2).map_err(decode_err)?;
    let mem_uid: Option<String> = row.try_get(3).map_err(decode_err)?;
    let mem_role: Option<String> = row.try_get(4).map_err(decode_err)?;
    let mem_status: Option<String> = row.try_get(5).map_err(decode_err)?;
    let mem_inv: Option<String> = row.try_get(6).map_err(decode_err)?;
    let mem_updated: Option<String> = row.try_get(7).map_err(decode_err)?;
    if user_status != "active"
        || !resolve_collaboration_access(actor_id, &owner, mem_role.as_deref(), mem_status.as_deref())
            .manage_members
    {
        return Ok(None);
    }
    let membership = if actor_id == owner {
        Value::Null
    } else {
        json!({
            "userId": mem_uid,
            "role": mem_role,
            "status": mem_status,
            "invitationId": mem_inv,
            "updatedAt": mem_updated,
        })
    };
    Ok(Some(canonical_sha256_pg(&json!({
        "workId": work_id,
        "actorId": actor_id,
        "owner": owner,
        "sessionVersion": session_version,
        "membership": membership,
    }))))
}

pub(crate) async fn compute_recipient_binding_on_client(
    client: &PgRwClient<'_>,
    work_id: &str,
    user_id: &str,
) -> Result<Option<RecipientBindingInfo>, PgRwError> {
    let Some(row) = client
        .query_opt(SELECT_RECIPIENT_BINDING_RO_SQL, &[&work_id, &user_id])
        .await
        .map_err(map_graph_pg_error)?
    else {
        return Ok(None);
    };
    let owner: String = row.try_get(0).map_err(decode_err)?;
    let uid: String = row.try_get(1).map_err(decode_err)?;
    let name: Option<String> = row.try_get(2).map_err(decode_err)?;
    let user_status: String = row.try_get(3).map_err(decode_err)?;
    let session_version: i32 = row.try_get(4).map_err(decode_err)?;
    let mem_role: Option<String> = row.try_get(6).map_err(decode_err)?;
    let mem_status: Option<String> = row.try_get(7).map_err(decode_err)?;
    let mem_inv: Option<String> = row.try_get(8).map_err(decode_err)?;
    let mem_updated: Option<String> = row.try_get(9).map_err(decode_err)?;
    if user_status != "active" {
        return Ok(None);
    }
    if owner == uid {
        let display_name = name
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or("Owner")
            .to_string();
        let digest = canonical_sha256_pg(&json!({
            "workId": work_id,
            "userId": uid,
            "owner": true,
            "sessionVersion": session_version,
        }));
        return Ok(Some(RecipientBindingInfo {
            user_id: uid,
            display_name,
            digest,
            can_receive_source: true,
        }));
    }
    let access = resolve_collaboration_access(&uid, &owner, mem_role.as_deref(), mem_status.as_deref());
    if mem_status.as_deref() != Some("active") || !access.view {
        return Ok(None);
    }
    let display_name = name
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(uid.as_str())
        .to_string();
    let digest = canonical_sha256_pg(&json!({
        "workId": work_id,
        "userId": uid,
        "sessionVersion": session_version,
        "invitationId": mem_inv,
        "role": mem_role,
        "status": mem_status,
        "updatedAt": mem_updated,
    }));
    Ok(Some(RecipientBindingInfo {
        user_id: uid,
        display_name,
        digest,
        can_receive_source: access.edit,
    }))
}

pub fn resolve_recipient_binding_ro(
    pool: &PgRwPool,
    work_id: &str,
    user_id: &str,
) -> Result<Option<RecipientBindingInfo>, PgRwError> {
    let wid = require_id(work_id, MAX_IDENTIFIER_CHARS)?;
    let uid = require_id(user_id, MAX_IDENTIFIER_CHARS)?;
    pool.with_query_client(move |client| {
        Box::pin(async move { compute_recipient_binding_on_client(&client, &wid, &uid).await })
    })
}

pub fn check_share_manager_ro(
    pool: &PgRwPool,
    actor_id: &str,
    work_id: &str,
) -> Result<String, PgRwError> {
    let actor = require_user_401(actor_id)?;
    let wid = require_id(work_id, MAX_IDENTIFIER_CHARS)?;
    pool.with_query_client(move |client| {
        Box::pin(async move {
            compute_manager_digest_on_client(&client, &actor, &wid)
                .await?
                .ok_or_else(|| PgRwError::Forbidden(FORBIDDEN_MSG.to_string()))
        })
    })
}
