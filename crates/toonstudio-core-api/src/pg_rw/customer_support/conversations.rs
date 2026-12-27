#![forbid(unsafe_code)]
//! `public.customer_support_conversation`, `public.customer_support_message` CRUD·잠금·전송·상태 전이.

use serde_json::{json, Value};

use crate::crypto::random_uuid_v4;
use crate::pg_rw::{PgRwError, PgRwPool};

use super::sql;
use super::{
    check_send_preconditions, check_status_transition, conflict, conversation_from_row, decode_err,
    detail_tx, is_valid_status, locked_conversation_tx, map_pg_error, require_non_empty_user,
    require_operator_client, require_operator_tx, require_uuid, PgErrorContext,
    CREATE_RATE_LIMIT_MSG, DUPLICATE_CLIENT_MSG_ID_MSG, INVALID_INPUT_MSG,
    MAX_ADMIN_MESSAGES_PER_HOUR, MAX_CONVERSATIONS_PER_HOUR, MAX_MESSAGE_CHARS,
    MAX_USER_MESSAGES_PER_HOUR, SEND_RATE_LIMIT_MSG,
};

pub fn ensure_operator(pool: &PgRwPool, actor_id: &str) -> Result<(), PgRwError> {
    let actor = require_non_empty_user(actor_id)?;
    pool.with_query_client(move |client| {
        Box::pin(async move { require_operator_client(&client, &actor).await })
    })
}

pub fn list_conversations(
    pool: &PgRwPool,
    actor_id: &str,
    admin: bool,
    status: Option<&str>,
    limit: usize,
    offset: usize,
) -> Result<Value, PgRwError> {
    let actor = require_non_empty_user(actor_id)?;
    if let Some(st) = status {
        if !is_valid_status(st) {
            return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.into()));
        }
    }
    let status_owned = status.map(str::to_string);
    let clamped_limit = i64::try_from(limit.clamp(1, 100)).unwrap_or(50);
    let clamped_offset = i64::try_from(offset.min(100_000)).unwrap_or(0);
    pool.with_query_client(move |client| {
        Box::pin(async move {
            if admin {
                require_operator_client(&client, &actor).await?;
            }
            let owner_param: Option<&str> = if admin { None } else { Some(actor.as_str()) };
            let status_param = status_owned.as_deref();
            let rows = client
                .query(
                    sql::LIST_CONVERSATIONS_SQL,
                    &[&owner_param, &status_param, &clamped_limit, &clamped_offset],
                )
                .await
                .map_err(|e| map_pg_error(e, PgErrorContext::General))?;
            let count_row = client
                .query_opt(sql::COUNT_CONVERSATIONS_SQL, &[&owner_param, &status_param])
                .await
                .map_err(|e| map_pg_error(e, PgErrorContext::General))?;
            let total: i32 = match count_row {
                Some(r) => r.try_get(0).map_err(decode_err)?,
                None => 0,
            };
            let mut items = Vec::with_capacity(rows.len());
            for row in &rows {
                items.push(conversation_from_row(row)?.to_json());
            }
            Ok(json!({ "items": items, "total": total.max(0) }))
        })
    })
}

pub fn create_conversation(
    pool: &PgRwPool,
    owner_id: &str,
    subject: &str,
    mode: &str,
) -> Result<Value, PgRwError> {
    let owner = require_non_empty_user(owner_id)?;
    let subj = subject.trim().to_string();
    if !(2..=120).contains(&subj.chars().count()) || subj.contains('\0') {
        return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.into()));
    }
    let initial_status = match mode {
        "human" => "waiting",
        "ai" => "ai",
        _ => return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.into())),
    };
    let id = random_uuid_v4();
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            tx.execute(sql::ADVISORY_LOCK_CREATE_SQL, &[&owner])
                .await
                .map_err(|e| map_pg_error(e, PgErrorContext::CreateConversation))?;
            let count_row = tx
                .query_one(sql::COUNT_RECENT_CREATED_SQL, &[&owner])
                .await
                .map_err(|e| map_pg_error(e, PgErrorContext::CreateConversation))?;
            let recent: i32 = count_row.try_get(0).map_err(decode_err)?;
            if recent >= MAX_CONVERSATIONS_PER_HOUR {
                return Err(PgRwError::RateLimited(CREATE_RATE_LIMIT_MSG.into()));
            }
            let row = tx
                .query_one(
                    sql::INSERT_CONVERSATION_SQL,
                    &[&id, &owner, &subj, &initial_status],
                )
                .await
                .map_err(|e| map_pg_error(e, PgErrorContext::CreateConversation))?;
            Ok(json!({ "conversation": conversation_from_row(&row)?.to_json(), "messages": [] }))
        })
    })
}

pub fn get_conversation_detail(
    pool: &PgRwPool,
    actor_id: &str,
    conversation_id: &str,
    admin: bool,
) -> Result<Value, PgRwError> {
    let actor = require_non_empty_user(actor_id)?;
    let cid = require_uuid(conversation_id)?;
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            if admin {
                require_operator_tx(tx, &actor).await?;
            }
            let owner_param: Option<&str> = if admin { None } else { Some(actor.as_str()) };
            detail_tx(tx, &cid, owner_param).await
        })
    })
}

pub fn send_message(
    pool: &PgRwPool,
    actor_id: &str,
    conversation_id: &str,
    client_message_id: &str,
    content: &str,
    admin: bool,
) -> Result<bool, PgRwError> {
    let actor = require_non_empty_user(actor_id)?;
    let cid = require_uuid(conversation_id)?;
    let cmid = require_uuid(client_message_id)?;
    let text = content.trim().to_string();
    if !(1..=MAX_MESSAGE_CHARS).contains(&text.chars().count()) || text.contains('\0') {
        return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.into()));
    }
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            if admin {
                require_operator_tx(tx, &actor).await?;
            }
            let owner_param: Option<&str> = if admin { None } else { Some(actor.as_str()) };
            let conv = locked_conversation_tx(tx, &cid, owner_param).await?;
            if let Some(dup) = tx
                .query_opt(sql::FIND_DUPLICATE_MESSAGE_SQL, &[&cid, &cmid])
                .await
                .map_err(|e| map_pg_error(e, PgErrorContext::SendMessage))?
            {
                let dup_content: String = dup.try_get(0).map_err(decode_err)?;
                let dup_sender: Option<String> = dup.try_get(1).map_err(decode_err)?;
                if dup_sender.as_deref() != Some(actor.as_str()) || dup_content != text {
                    return Err(conflict(DUPLICATE_CLIENT_MSG_ID_MSG));
                }
                return Ok(false);
            }
            let count_row = tx
                .query_one(sql::COUNT_MESSAGES_SQL, &[&cid])
                .await
                .map_err(|e| map_pg_error(e, PgErrorContext::SendMessage))?;
            let msg_count: i32 = count_row.try_get(0).map_err(decode_err)?;
            check_send_preconditions(&conv.status, conv.ai_lease_active, msg_count, admin)?;
            tx.execute(sql::ADVISORY_LOCK_SEND_SQL, &[&actor])
                .await
                .map_err(|e| map_pg_error(e, PgErrorContext::SendMessage))?;
            let recent_row = tx
                .query_one(sql::COUNT_RECENT_SENT_SQL, &[&actor])
                .await
                .map_err(|e| map_pg_error(e, PgErrorContext::SendMessage))?;
            let recent: i32 = recent_row.try_get(0).map_err(decode_err)?;
            let max_per_hr = if admin {
                MAX_ADMIN_MESSAGES_PER_HOUR
            } else {
                MAX_USER_MESSAGES_PER_HOUR
            };
            if recent >= max_per_hr {
                return Err(PgRwError::RateLimited(SEND_RATE_LIMIT_MSG.into()));
            }
            let msg_id = random_uuid_v4();
            let role = if admin { "admin" } else { "user" };
            tx.execute(
                sql::INSERT_USER_OR_ADMIN_MESSAGE_SQL,
                &[&msg_id, &cid, &cmid, &role, &actor, &text],
            )
            .await
            .map_err(|e| map_pg_error(e, PgErrorContext::SendMessage))?;
            let next_status = if admin { "open" } else { conv.status.as_str() };
            tx.execute(sql::UPDATE_CONVERSATION_STATUS_SQL, &[&cid, &next_status])
                .await
                .map_err(|e| map_pg_error(e, PgErrorContext::SendMessage))?;
            Ok(true)
        })
    })
}

pub fn set_conversation_status(
    pool: &PgRwPool,
    actor_id: &str,
    conversation_id: &str,
    target_status: &str,
    admin: bool,
) -> Result<Value, PgRwError> {
    let actor = require_non_empty_user(actor_id)?;
    let cid = require_uuid(conversation_id)?;
    let allowed = if admin {
        matches!(target_status, "open" | "closed")
    } else {
        matches!(target_status, "waiting" | "closed")
    };
    if !allowed {
        return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.into()));
    }
    let next_status = target_status.to_string();
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            if admin {
                require_operator_tx(tx, &actor).await?;
            }
            let owner_param: Option<&str> = if admin { None } else { Some(actor.as_str()) };
            let conv = locked_conversation_tx(tx, &cid, owner_param).await?;
            check_status_transition(owner_param.is_some(), &conv.status, &next_status)?;
            tx.execute(sql::UPDATE_CONVERSATION_STATUS_SQL, &[&cid, &next_status])
                .await
                .map_err(|e| map_pg_error(e, PgErrorContext::ConversationScoped))?;
            detail_tx(tx, &cid, owner_param).await
        })
    })
}
