#![forbid(unsafe_code)]
//! 회원 메시지용 사용자·팔로우·컨텍스트 조회 helper 및 수신 설정·차단·신고(6개 라우트).

use deadpool_postgres::Transaction;
use serde::Serialize;
use serde_json::{json, Value};
use tokio_postgres::Row;

use super::sql;
use super::{
    build_direct_message_key, decode_err, decode_json_object_text, map_pg_error,
    parse_receive_from, require_non_empty_actor, validate_id, validate_report_details,
    MessagingPgError, MessagingTxExit, PgErrorContext, ReceiveFrom, ReportMessageInput,
    UpdatePreferencesInput, BLOCKED_FORBIDDEN_MSG, CONTEXT_ACCESS_FORBIDDEN_MSG,
    CONTEXT_NOT_FOUND_MSG, DELETED_USER_NAME, EMPTY_PREFS_MSG, GENERAL_CONTEXT_LABEL,
    INACTIVE_USER_MSG, MESSAGE_NOT_FOUND_MSG, PREF_FOLLOWERS_MSG, PREF_MUTUALS_MSG,
    PREF_NOBODY_MSG, REPORT_OWN_MESSAGE_MSG, SELF_CONFLICT_MSG, STORE_UNAVAILABLE_MSG,
    USER_NOT_FOUND_MSG,
};
use crate::crypto::random_uuid_v4;
use crate::http_types::percent_encode_component;
use crate::pg_rw::{PgRwClient, PgRwError, PgRwPool};

#[derive(Debug, Clone)]
pub(super) struct UserSnapshot {
    pub id: String,
    pub name: Option<String>,
    pub status: String,
    pub email_verified: bool,
    pub created_at_ms: Option<i64>,
    pub has_oauth_account: bool,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct ContextProjection {
    #[serde(rename = "type")]
    pub context_type: String,
    pub id: Option<String>,
    pub label: String,
    pub href: Option<String>,
}

pub fn display_name(name: Option<&str>, user_id: &str, status: &str) -> String {
    if status == "deleted" {
        return DELETED_USER_NAME.to_string();
    }
    if let Some(trimmed) = name.map(str::trim).filter(|s| !s.is_empty()) {
        return trimmed.chars().take(160).collect();
    }
    user_id.chars().take(160).collect()
}

pub(super) fn project_user(
    user_id: &str,
    name: Option<&str>,
    image: Option<&str>,
    avatar: Option<&str>,
    status: &str,
) -> Value {
    let deleted = status == "deleted";
    json!({
        "id": user_id,
        "name": display_name(name, user_id, status),
        "image": if deleted { None } else { image },
        "avatar": if deleted { None } else { avatar },
    })
}

pub(super) fn project_preferences_json(
    receive_from: &str,
    email_notification: bool,
    read_receipt: bool,
    updated_at: Option<&str>,
) -> Value {
    json!({
        "receiveFrom": receive_from,
        "emailNotification": email_notification,
        "readReceipt": read_receipt,
        "updatedAt": updated_at,
    })
}

pub(super) async fn require_existing_user(
    client: &PgRwClient<'_>,
    user_id: &str,
) -> Result<UserSnapshot, PgRwError> {
    let row = client
        .query_opt(sql::SELECT_USER_SNAPSHOT_SQL, &[&user_id])
        .await
        .map_err(|e| map_pg_error(e, PgErrorContext::UserScoped))?
        .ok_or_else(|| PgRwError::NotFound(USER_NOT_FOUND_MSG.into()))?;
    Ok(UserSnapshot {
        id: row.try_get(0).map_err(decode_err)?,
        name: row.try_get(1).map_err(decode_err)?,
        status: row.try_get(4).map_err(decode_err)?,
        email_verified: row.try_get(5).map_err(decode_err)?,
        created_at_ms: row.try_get(6).map_err(decode_err)?,
        has_oauth_account: row.try_get(7).map_err(decode_err)?,
    })
}

pub(super) async fn require_active_user(
    client: &PgRwClient<'_>,
    user_id: &str,
) -> Result<UserSnapshot, PgRwError> {
    let user = require_existing_user(client, user_id).await?;
    if user.status != "active" {
        return Err(PgRwError::Forbidden(INACTIVE_USER_MSG.into()));
    }
    Ok(user)
}

pub(super) async fn lock_pair_advisory(
    tx: &Transaction<'_>,
    dm_key: &str,
) -> Result<(), PgRwError> {
    tx.execute(sql::ADVISORY_LOCK_PAIR_SQL, &[&dm_key])
        .await
        .map_err(|e| map_pg_error(e, PgErrorContext::General))?;
    Ok(())
}

pub(super) async fn require_unblocked(
    client: &PgRwClient<'_>,
    actor_user_id: &str,
    other_user_id: &str,
) -> Result<(), PgRwError> {
    let found = client
        .query_opt(sql::CHECK_BLOCKED_BETWEEN_SQL, &[&actor_user_id, &other_user_id])
        .await
        .map_err(|e| map_pg_error(e, PgErrorContext::General))?;
    if found.is_some() {
        return Err(PgRwError::Forbidden(BLOCKED_FORBIDDEN_MSG.into()));
    }
    Ok(())
}

pub(super) async fn require_recipient_allows(
    client: &PgRwClient<'_>,
    actor_user_id: &str,
    recipient_user_id: &str,
) -> Result<(), PgRwError> {
    let pref_row = client
        .query_opt(sql::SELECT_RECIPIENT_RECEIVE_FROM_SQL, &[&recipient_user_id])
        .await
        .map_err(|e| map_pg_error(e, PgErrorContext::General))?;
    let raw_pref: Option<String> = match pref_row {
        Some(r) => r.try_get(0).map_err(decode_err)?,
        None => None,
    };
    let receive_from = raw_pref
        .as_deref()
        .and_then(|raw| parse_receive_from(raw).ok())
        .unwrap_or(ReceiveFrom::Everyone);
    match receive_from {
        ReceiveFrom::Everyone => Ok(()),
        ReceiveFrom::Nobody => Err(PgRwError::Forbidden(PREF_NOBODY_MSG.into())),
        ReceiveFrom::Followers | ReceiveFrom::Mutuals => {
            let row = client
                .query_opt(
                    sql::SELECT_FOLLOW_RELATION_SQL,
                    &[&actor_user_id, &recipient_user_id],
                )
                .await
                .map_err(|e| map_pg_error(e, PgErrorContext::General))?;
            let (follows, followed_back) = match row {
                Some(r) => (
                    r.try_get::<_, bool>(0).map_err(decode_err)?,
                    r.try_get::<_, bool>(1).map_err(decode_err)?,
                ),
                None => (false, false),
            };
            let allowed = match receive_from {
                ReceiveFrom::Followers => follows,
                ReceiveFrom::Mutuals => follows && followed_back,
                _ => true,
            };
            if !allowed {
                let msg = if receive_from == ReceiveFrom::Followers {
                    PREF_FOLLOWERS_MSG
                } else {
                    PREF_MUTUALS_MSG
                };
                return Err(PgRwError::Forbidden(msg.into()));
            }
            Ok(())
        }
    }
}

pub(super) async fn resolve_context(
    client: &PgRwClient<'_>,
    actor_user_id: &str,
    recipient_user_id: &str,
    context_type: &str,
    context_id: Option<&str>,
) -> Result<ContextProjection, PgRwError> {
    if context_type == "profile" {
        let target = require_existing_user(client, recipient_user_id).await?;
        return Ok(ContextProjection {
            context_type: "profile".to_string(),
            id: Some(recipient_user_id.to_string()),
            label: display_name(target.name.as_deref(), &target.id, &target.status),
            href: Some(format!("/u/{}", percent_encode_component(recipient_user_id))),
        });
    }
    if context_type == "general" {
        return Ok(ContextProjection {
            context_type: "general".to_string(),
            id: None,
            label: GENERAL_CONTEXT_LABEL.to_string(),
            href: None,
        });
    }
    let cid = context_id.ok_or_else(|| PgRwError::NotFound(CONTEXT_NOT_FOUND_MSG.into()))?;
    let row = client
        .query_opt(
            sql::SELECT_WORK_CONTEXT_SQL,
            &[&cid, &actor_user_id, &recipient_user_id],
        )
        .await
        .map_err(|e| map_pg_error(e, PgErrorContext::General))?
        .ok_or_else(|| PgRwError::NotFound(CONTEXT_NOT_FOUND_MSG.into()))?;
    let work_id: String = row.try_get(0).map_err(decode_err)?;
    let owner_id: String = row.try_get(1).map_err(decode_err)?;
    let title: String = row.try_get(2).map_err(decode_err)?;
    let status: String = row.try_get(3).map_err(decode_err)?;
    let hidden: bool = row.try_get(4).map_err(decode_err)?;
    let actor_collab: bool = row.try_get(5).map_err(decode_err)?;
    let recipient_collab: bool = row.try_get(6).map_err(decode_err)?;

    if context_type == "work" {
        if hidden || status != "published" {
            return Err(PgRwError::Forbidden(CONTEXT_ACCESS_FORBIDDEN_MSG.into()));
        }
        return Ok(ContextProjection {
            context_type: "work".to_string(),
            id: Some(work_id.clone()),
            label: title,
            href: Some(format!(
                "/showcase/work/{}",
                percent_encode_component(&work_id)
            )),
        });
    }
    let actor_can = owner_id == actor_user_id || actor_collab;
    let recipient_can = owner_id == recipient_user_id || recipient_collab;
    if !actor_can || !recipient_can {
        return Err(PgRwError::Forbidden(CONTEXT_ACCESS_FORBIDDEN_MSG.into()));
    }
    Ok(ContextProjection {
        context_type: "project".to_string(),
        id: Some(work_id.clone()),
        label: title,
        href: Some(format!(
            "/studio/work/{}",
            percent_encode_component(&work_id)
        )),
    })
}

fn evidence_row_from_pg(row: &Row) -> Result<Value, PgRwError> {
    let id: String = row.try_get(0).map_err(decode_err)?;
    let sender_id: Option<String> = row.try_get(1).map_err(decode_err)?;
    let msg_type: String = row.try_get(2).map_err(decode_err)?;
    let body: String = row.try_get(3).map_err(decode_err)?;
    let metadata_raw: String = row.try_get(4).map_err(decode_err)?;
    let created_at: String = row.try_get(5).map_err(decode_err)?;
    Ok(json!({
        "id": id,
        "senderId": sender_id,
        "type": msg_type,
        "body": body,
        "metadata": decode_json_object_text(&metadata_raw),
        "createdAt": created_at,
    }))
}

/// Cross-domain helper to verify whether either member has blocked the other.
pub fn is_blocked_between(
    pool: &PgRwPool,
    first_user_id: &str,
    second_user_id: &str,
) -> Result<bool, MessagingPgError> {
    let first = first_user_id.to_string();
    let second = second_user_id.to_string();
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let found = client
                .query_opt(sql::CHECK_BLOCKED_BETWEEN_SQL, &[&first, &second])
                .await
                .map_err(|e| map_pg_error(e, PgErrorContext::General))?;
            Ok(found.is_some())
        })
    })
    .map_err(MessagingPgError::from)
}

/// `GET /api/messages/preferences`
pub fn get_preferences(pool: &PgRwPool, actor_user_id: &str) -> Result<Value, MessagingPgError> {
    let actor = require_non_empty_actor(actor_user_id)?;
    pool.with_query_client(move |client| {
        Box::pin(async move {
            require_active_user(&client, &actor).await?;
            let row = client
                .query_opt(sql::SELECT_PREFERENCES_SQL, &[&actor])
                .await
                .map_err(|e| map_pg_error(e, PgErrorContext::General))?;
            match row {
                Some(r) => Ok(project_preferences_json(
                    &r.try_get::<_, String>(0).map_err(decode_err)?,
                    r.try_get(1).map_err(decode_err)?,
                    r.try_get(2).map_err(decode_err)?,
                    r.try_get::<_, Option<String>>(3)
                        .map_err(decode_err)?
                        .as_deref(),
                )),
                None => Ok(project_preferences_json("everyone", false, true, None)),
            }
        })
    })
    .map_err(MessagingPgError::from)
}

/// `PATCH /api/messages/preferences`
pub fn update_preferences(
    pool: &PgRwPool,
    actor_user_id: &str,
    input: &UpdatePreferencesInput,
) -> Result<Value, MessagingPgError> {
    let actor = require_non_empty_actor(actor_user_id)?;
    if input.receive_from.is_none()
        && input.email_notification.is_none()
        && input.read_receipt.is_none()
    {
        return Err(MessagingPgError::BadRequest(EMPTY_PREFS_MSG.into()));
    }
    let receive_from = input.receive_from.map(ReceiveFrom::as_str);
    let email_notification = input.email_notification;
    let read_receipt = input.read_receipt;
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let client = PgRwClient::Tx(tx);
            require_active_user(&client, &actor).await?;
            let row = tx
                .query_one(
                    sql::UPSERT_PREFERENCES_SQL,
                    &[&actor, &receive_from, &email_notification, &read_receipt],
                )
                .await
                .map_err(|e| map_pg_error(e, PgErrorContext::General))?;
            Ok(project_preferences_json(
                &row.try_get::<_, String>(0).map_err(decode_err)?,
                row.try_get(1).map_err(decode_err)?,
                row.try_get(2).map_err(decode_err)?,
                row.try_get::<_, Option<String>>(3)
                    .map_err(decode_err)?
                    .as_deref(),
            ))
        })
    })
    .map_err(MessagingPgError::from)
}

/// `GET /api/messages/blocks`
pub fn list_blocks(pool: &PgRwPool, actor_user_id: &str) -> Result<Value, MessagingPgError> {
    let actor = require_non_empty_actor(actor_user_id)?;
    pool.with_query_client(move |client| {
        Box::pin(async move {
            require_active_user(&client, &actor).await?;
            let rows = client
                .query(sql::LIST_BLOCKS_SQL, &[&actor])
                .await
                .map_err(|e| map_pg_error(e, PgErrorContext::General))?;
            let mut items = Vec::with_capacity(rows.len());
            for row in &rows {
                let uid: String = row.try_get(0).map_err(decode_err)?;
                let name: Option<String> = row.try_get(1).map_err(decode_err)?;
                let image: Option<String> = row.try_get(2).map_err(decode_err)?;
                let avatar: Option<String> = row.try_get(3).map_err(decode_err)?;
                let status: String = row.try_get(4).map_err(decode_err)?;
                let blocked_at: String = row.try_get(5).map_err(decode_err)?;
                items.push(json!({
                    "user": project_user(&uid, name.as_deref(), image.as_deref(), avatar.as_deref(), &status),
                    "blockedAt": blocked_at,
                }));
            }
            Ok(json!({ "items": items }))
        })
    })
    .map_err(MessagingPgError::from)
}

/// `POST /api/messages/blocks/:userId`
pub fn block_user(
    pool: &PgRwPool,
    actor_user_id: &str,
    target_user_id: &str,
) -> Result<Value, MessagingPgError> {
    let actor = require_non_empty_actor(actor_user_id)?;
    let target = validate_id(target_user_id)?;
    if actor == target {
        return Err(MessagingPgError::Conflict(SELF_CONFLICT_MSG.into()));
    }
    let dm_key = build_direct_message_key(&actor, &target);
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let client = PgRwClient::Tx(tx);
            require_active_user(&client, &actor).await?;
            require_existing_user(&client, &target).await?;
            lock_pair_advisory(tx, &dm_key).await?;
            tx.execute(sql::INSERT_BLOCK_SQL, &[&actor, &target])
                .await
                .map_err(|e| map_pg_error(e, PgErrorContext::UserScoped))?;
            tx.execute(sql::ARCHIVE_PAIR_THREADS_ON_BLOCK_SQL, &[&actor, &target])
                .await
                .map_err(|e| map_pg_error(e, PgErrorContext::General))?;
            Ok(json!({ "blocked": true, "userId": target }))
        })
    })
    .map_err(MessagingPgError::from)
}

/// `DELETE /api/messages/blocks/:userId`
pub fn unblock_user(
    pool: &PgRwPool,
    actor_user_id: &str,
    target_user_id: &str,
) -> Result<Value, MessagingPgError> {
    let actor = require_non_empty_actor(actor_user_id)?;
    let target = validate_id(target_user_id)?;
    let dm_key = build_direct_message_key(&actor, &target);
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let client = PgRwClient::Tx(tx);
            require_active_user(&client, &actor).await?;
            if actor != target {
                lock_pair_advisory(tx, &dm_key).await?;
            }
            tx.execute(sql::DELETE_BLOCK_SQL, &[&actor, &target])
                .await
                .map_err(|e| map_pg_error(e, PgErrorContext::General))?;
            Ok(json!({ "blocked": false, "userId": target }))
        })
    })
    .map_err(MessagingPgError::from)
}

/// `POST /api/messages/:messageId/report`
pub fn report_message(
    pool: &PgRwPool,
    actor_user_id: &str,
    message_id: &str,
    input: &ReportMessageInput,
) -> Result<Value, MessagingPgError> {
    let actor = require_non_empty_actor(actor_user_id)?;
    let mid = validate_id(message_id)?;
    let reason = input.reason.as_str();
    let details = validate_report_details(&input.details)?;
    let report_id = random_uuid_v4();
    let exit = pool
        .with_rw_tx(move |tx| {
            Box::pin(async move {
                let client = PgRwClient::Tx(tx);
                require_active_user(&client, &actor).await?;
                let target_row = tx
                    .query_opt(sql::FIND_REPORTABLE_MESSAGE_SQL, &[&actor, &mid])
                    .await
                    .map_err(|e| map_pg_error(e, PgErrorContext::ReportMessage))?
                    .ok_or_else(|| PgRwError::NotFound(MESSAGE_NOT_FOUND_MSG.into()))?;
                let target_id: String = target_row.try_get(0).map_err(decode_err)?;
                let thread_id: String = target_row.try_get(1).map_err(decode_err)?;
                let sender_id: Option<String> = target_row.try_get(2).map_err(decode_err)?;
                let msg_type: String = target_row.try_get(3).map_err(decode_err)?;
                let body: String = target_row.try_get(4).map_err(decode_err)?;
                let metadata_raw: String = target_row.try_get(5).map_err(decode_err)?;
                let created_at: String = target_row.try_get(6).map_err(decode_err)?;
                let captured_at: String = target_row.try_get(7).map_err(decode_err)?;

                let Some(reported_user_id) = sender_id else {
                    return Err(PgRwError::Forbidden(REPORT_OWN_MESSAGE_MSG.into()));
                };
                if reported_user_id == actor {
                    return Err(PgRwError::Forbidden(REPORT_OWN_MESSAGE_MSG.into()));
                }

                let before_rows = tx
                    .query(
                        sql::SELECT_REPORT_EVIDENCE_BEFORE_SQL,
                        &[&thread_id, &target_id],
                    )
                    .await
                    .map_err(|e| map_pg_error(e, PgErrorContext::ReportMessage))?;
                let after_rows = tx
                    .query(
                        sql::SELECT_REPORT_EVIDENCE_AFTER_SQL,
                        &[&thread_id, &target_id],
                    )
                    .await
                    .map_err(|e| map_pg_error(e, PgErrorContext::ReportMessage))?;

                let mut before = Vec::with_capacity(before_rows.len());
                for row in &before_rows {
                    before.push(evidence_row_from_pg(row)?);
                }
                let mut after = Vec::with_capacity(after_rows.len());
                for row in &after_rows {
                    after.push(evidence_row_from_pg(row)?);
                }
                let target_json = json!({
                    "id": target_id,
                    "senderId": reported_user_id,
                    "type": msg_type,
                    "body": body,
                    "metadata": decode_json_object_text(&metadata_raw),
                    "createdAt": created_at,
                });
                let evidence_messages = super::assemble_report_evidence(before, target_json, after);
                let snapshot = json!({
                    "schemaVersion": 1,
                    "capturedAt": captured_at,
                    "threadId": thread_id,
                    "targetMessageId": target_id,
                    "messages": evidence_messages,
                });
                let snapshot_text = serde_json::to_string(&snapshot)
                    .map_err(|_| PgRwError::Unavailable(STORE_UNAVAILABLE_MSG.into()))?;

                match tx
                    .execute(
                        sql::INSERT_REPORT_SQL,
                        &[
                            &report_id,
                            &actor,
                            &reported_user_id,
                            &target_id,
                            &reason,
                            &details,
                            &snapshot_text,
                        ],
                    )
                    .await
                {
                    Ok(_) => Ok(MessagingTxExit::Done(json!({ "id": report_id, "status": "open" }))),
                    Err(e) => {
                        if e.as_db_error().is_some_and(|db| db.code().code() == "23505") {
                            return Ok(MessagingTxExit::AlreadyReported);
                        }
                        Err(map_pg_error(e, PgErrorContext::ReportMessage))
                    }
                }
            })
        })
        .map_err(MessagingPgError::from)?;
    exit.into_result()
}
