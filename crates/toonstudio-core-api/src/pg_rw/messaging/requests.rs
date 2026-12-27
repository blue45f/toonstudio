#![forbid(unsafe_code)]
//! 회원 메시지 요청 생성·수락·거절 및 메시지 전송 4개 쓰기 라우트(`with_rw_tx` 원자 잠금).
//!
//! 락 순서(데드락 방지 DAG):
//! `rate_limit(actor)` -> `pair(dm_key)` -> `thread(thread_id)` -> `participant(thread_id, user_id)`.

use deadpool_postgres::Transaction;
use serde_json::{json, Value};

use super::directory_moderation::{
    lock_pair_advisory, require_active_user, require_recipient_allows, require_unblocked,
    resolve_context, UserSnapshot,
};
use super::sql;
use super::threads::{
    load_thread_detail, message_type_for_context, project_message_json, MessageProjectionInput,
};
use super::{
    build_direct_message_key, conflict_err, contains_external_url, decode_err,
    decode_json_object_text, map_pg_error, normalize_text, ordered_pair, require_non_empty_actor,
    validate_id, validate_optional_context_label, ContextType, CreateRequestInput, MessageKind,
    MessagingPgError, MessagingTxExit, PgErrorContext, SendMessageInput,
    CARD_CONTEXT_REQUIRED_MSG, CONTEXT_ID_REQUIRED_MSG, DEFAULT_THREAD_DETAIL_LIMIT,
    EXTERNAL_URL_MSG, INVALID_STATE_MSG, MAX_DUP_MESSAGES_24H, MAX_DUP_REQUEST_TEXT,
    MAX_GLOBAL_MESSAGES_10M, MAX_NEW_THREADS_NEW_ACCOUNT, MAX_NEW_THREADS_STANDARD,
    MAX_THREAD_MESSAGES_10M, MESSAGE_NOT_FOUND_MSG, MESSAGE_TEXT_MAX_CHARS, NEW_ACCOUNT_AGE_MS,
    REQUEST_RECIPIENT_ONLY_MSG, REQUEST_TEXT_MAX_CHARS, SELF_CONFLICT_MSG, STORE_UNAVAILABLE_MSG,
    THREAD_NOT_FOUND_MSG, VERIFICATION_REQUIRED_MSG,
};
use crate::crypto::{random_uuid_v4, unix_timestamp_ms};
use crate::pg_rw::{PgRwClient, PgRwError, PgRwPool};

struct LockedThread {
    state: String,
    request_recipient_id: String,
    member_a_id: String,
    member_b_id: String,
}

async fn lock_actor_rate_limit(tx: &Transaction<'_>, actor_user_id: &str) -> Result<(), PgRwError> {
    tx.execute(sql::ADVISORY_LOCK_RATE_LIMIT_SQL, &[&actor_user_id])
        .await
        .map_err(|e| map_pg_error(e, PgErrorContext::General))?;
    Ok(())
}

async fn lock_thread(
    tx: &Transaction<'_>,
    actor_user_id: &str,
    thread_id: &str,
) -> Result<LockedThread, PgRwError> {
    let row = tx
        .query_opt(sql::LOCK_THREAD_FOR_PARTICIPANT_SQL, &[&thread_id, &actor_user_id])
        .await
        .map_err(|e| map_pg_error(e, PgErrorContext::General))?
        .ok_or_else(|| PgRwError::NotFound(THREAD_NOT_FOUND_MSG.into()))?;
    Ok(LockedThread {
        state: row.try_get(1).map_err(decode_err)?,
        request_recipient_id: row.try_get(2).map_err(decode_err)?,
        member_a_id: row.try_get(3).map_err(decode_err)?,
        member_b_id: row.try_get(4).map_err(decode_err)?,
    })
}

/// Acquires `pair(dm_key)` before `thread(thread_id)` to prevent AB-BA deadlocks with `create_request`.
async fn lock_pair_then_thread(
    tx: &Transaction<'_>,
    actor_user_id: &str,
    thread_id: &str,
) -> Result<(LockedThread, String), PgRwError> {
    let pair_row = tx
        .query_opt(
            sql::SELECT_THREAD_PAIR_FOR_PARTICIPANT_SQL,
            &[&thread_id, &actor_user_id],
        )
        .await
        .map_err(|e| map_pg_error(e, PgErrorContext::General))?
        .ok_or_else(|| PgRwError::NotFound(THREAD_NOT_FOUND_MSG.into()))?;
    let member_a_id: String = pair_row.try_get(0).map_err(decode_err)?;
    let member_b_id: String = pair_row.try_get(1).map_err(decode_err)?;
    let other_user_id = if member_a_id == actor_user_id {
        member_b_id
    } else {
        member_a_id
    };
    let dm_key = build_direct_message_key(actor_user_id, &other_user_id);
    lock_pair_advisory(tx, &dm_key).await?;
    let thread = lock_thread(tx, actor_user_id, thread_id).await?;
    if build_direct_message_key(&thread.member_a_id, &thread.member_b_id) != dm_key {
        return Err(conflict_err(INVALID_STATE_MSG));
    }
    Ok((thread, other_user_id))
}

pub(crate) fn new_thread_limit_for_age_ms(created_at_ms: Option<i64>, now_ms: u64) -> i64 {
    let created = created_at_ms.map(|v| v.max(0) as u64).unwrap_or(now_ms);
    if now_ms.saturating_sub(created) < NEW_ACCOUNT_AGE_MS {
        MAX_NEW_THREADS_NEW_ACCOUNT
    } else {
        MAX_NEW_THREADS_STANDARD
    }
}

async fn check_new_thread_rate_limits(
    tx: &Transaction<'_>,
    actor: &UserSnapshot,
    body: &str,
) -> Result<Option<(&'static str, u64)>, PgRwError> {
    let limit = new_thread_limit_for_age_ms(actor.created_at_ms, unix_timestamp_ms());
    let thread_row = tx
        .query_one(sql::COUNT_RECENT_NEW_THREADS_SQL, &[&actor.id])
        .await
        .map_err(|e| map_pg_error(e, PgErrorContext::General))?;
    let recent_threads: i64 = thread_row.try_get(0).map_err(decode_err)?;
    if recent_threads >= limit {
        let retry: i64 = thread_row.try_get(1).map_err(decode_err)?;
        return Ok(Some(("new_threads", retry.max(1) as u64)));
    }
    let dup_row = tx
        .query_one(sql::COUNT_RECENT_DUPLICATE_TEXT_SQL, &[&actor.id, &body])
        .await
        .map_err(|e| map_pg_error(e, PgErrorContext::General))?;
    let recent_dups: i64 = dup_row.try_get(0).map_err(decode_err)?;
    if recent_dups >= MAX_DUP_REQUEST_TEXT {
        let retry: i64 = dup_row.try_get(1).map_err(decode_err)?;
        return Ok(Some(("duplicate", retry.max(1) as u64)));
    }
    Ok(None)
}

async fn check_message_rate_limits(
    tx: &Transaction<'_>,
    actor_user_id: &str,
    thread_id: &str,
    body: &str,
) -> Result<Option<(&'static str, u64)>, PgRwError> {
    let row = tx
        .query_one(
            sql::COUNT_MESSAGE_RATE_LIMITS_SQL,
            &[&actor_user_id, &thread_id, &body],
        )
        .await
        .map_err(|e| map_pg_error(e, PgErrorContext::General))?;
    let thread_count: i64 = row.try_get(0).map_err(decode_err)?;
    if thread_count >= MAX_THREAD_MESSAGES_10M {
        let retry: i64 = row.try_get(1).map_err(decode_err)?;
        return Ok(Some(("thread_messages", retry.max(1) as u64)));
    }
    let global_count: i64 = row.try_get(2).map_err(decode_err)?;
    if global_count >= MAX_GLOBAL_MESSAGES_10M {
        let retry: i64 = row.try_get(3).map_err(decode_err)?;
        return Ok(Some(("global_messages", retry.max(1) as u64)));
    }
    let dup_count: i64 = row.try_get(4).map_err(decode_err)?;
    if dup_count >= MAX_DUP_MESSAGES_24H {
        let retry: i64 = row.try_get(5).map_err(decode_err)?;
        return Ok(Some(("duplicate", retry.max(1) as u64)));
    }
    Ok(None)
}

/// `POST /api/messages/requests`
pub fn create_request(
    pool: &PgRwPool,
    actor_user_id: &str,
    input: &CreateRequestInput,
) -> Result<Value, MessagingPgError> {
    let actor_id = require_non_empty_actor(actor_user_id)?;
    let recipient_id = validate_id(&input.recipient_id)?;
    let text = normalize_text(&input.text, REQUEST_TEXT_MAX_CHARS)?;
    let context_id = input.context_id.as_deref().map(validate_id).transpose()?;
    let _context_label = validate_optional_context_label(input.context_label.as_deref())?;
    let context_type = input.context_type;
    let category = input.category.as_str();
    if matches!(context_type, ContextType::Work | ContextType::Project) && context_id.is_none() {
        return Err(MessagingPgError::BadRequest(CONTEXT_ID_REQUIRED_MSG.into()));
    }
    if contains_external_url(&text) {
        return Err(MessagingPgError::BadRequest(EXTERNAL_URL_MSG.into()));
    }
    if actor_id == recipient_id {
        return Err(MessagingPgError::Conflict(SELF_CONFLICT_MSG.into()));
    }

    let (member_a, member_b) = {
        let (a, b) = ordered_pair(&actor_id, &recipient_id);
        (a.to_string(), b.to_string())
    };
    let dm_key = build_direct_message_key(&actor_id, &recipient_id);
    let thread_id = random_uuid_v4();
    let message_id = random_uuid_v4();

    let exit = pool
        .with_rw_tx(move |tx| {
            Box::pin(async move {
                let client = PgRwClient::Tx(tx);
                let actor = require_active_user(&client, &actor_id).await?;
                require_active_user(&client, &recipient_id).await?;
                lock_actor_rate_limit(tx, &actor_id).await?;
                if !actor.email_verified && !actor.has_oauth_account {
                    return Err(PgRwError::Forbidden(VERIFICATION_REQUIRED_MSG.into()));
                }
                lock_pair_advisory(tx, &dm_key).await?;
                require_unblocked(&client, &actor_id, &recipient_id).await?;
                require_recipient_allows(&client, &actor_id, &recipient_id).await?;
                let context = resolve_context(
                    &client,
                    &actor_id,
                    &recipient_id,
                    context_type.as_str(),
                    context_id.as_deref(),
                )
                .await?;
                if let Some((reason, retry_after_secs)) =
                    check_new_thread_rate_limits(tx, &actor, &text).await?
                {
                    return Ok(MessagingTxExit::RateLimited {
                        reason,
                        retry_after_secs,
                    });
                }
                if tx
                    .query_opt(sql::LOCK_THREAD_BY_DM_KEY_SQL, &[&dm_key])
                    .await
                    .map_err(|e| map_pg_error(e, PgErrorContext::CreateRequest))?
                    .is_some()
                {
                    return Ok(MessagingTxExit::ThreadExists);
                }

                let msg_type = message_type_for_context(&context.context_type);
                let metadata_text = if msg_type == "text" {
                    "{}".to_string()
                } else {
                    serde_json::to_string(&json!({ "context": &context }))
                        .map_err(|_| PgRwError::Unavailable(STORE_UNAVAILABLE_MSG.into()))?
                };
                if let Err(err) = tx
                    .execute(
                        sql::INSERT_THREAD_SQL,
                        &[
                            &thread_id,
                            &dm_key,
                            &member_a,
                            &member_b,
                            &actor_id,
                            &recipient_id,
                            &category,
                            &context.context_type,
                            &context.id,
                            &context.label,
                        ],
                    )
                    .await
                {
                    if err.as_db_error().is_some_and(|db| db.code().code() == "23505") {
                        return Ok(MessagingTxExit::ThreadExists);
                    }
                    return Err(map_pg_error(err, PgErrorContext::CreateRequest));
                }
                tx.execute(
                    sql::INSERT_REQUEST_PARTICIPANTS_SQL,
                    &[&thread_id, &actor_id, &recipient_id, &message_id],
                )
                .await
                .map_err(|e| map_pg_error(e, PgErrorContext::CreateRequest))?;
                tx.execute(
                    sql::INSERT_FIRST_MESSAGE_SQL,
                    &[&message_id, &thread_id, &actor_id, &msg_type, &text, &metadata_text],
                )
                .await
                .map_err(|e| map_pg_error(e, PgErrorContext::CreateRequest))?;
                let detail = load_thread_detail(
                    &client,
                    &actor_id,
                    &thread_id,
                    None,
                    DEFAULT_THREAD_DETAIL_LIMIT,
                )
                .await?;
                Ok(MessagingTxExit::Done(detail))
            })
        })
        .map_err(MessagingPgError::from)?;
    exit.into_result()
}

/// `POST /api/messages/requests/:threadId/accept`
pub fn accept_request(
    pool: &PgRwPool,
    actor_user_id: &str,
    thread_id: &str,
) -> Result<Value, MessagingPgError> {
    let actor = require_non_empty_actor(actor_user_id)?;
    let tid = validate_id(thread_id)?;
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let client = PgRwClient::Tx(tx);
            require_active_user(&client, &actor).await?;
            let (thread, other_user_id) = lock_pair_then_thread(tx, &actor, &tid).await?;
            if thread.state != "pending" {
                return Err(conflict_err(INVALID_STATE_MSG));
            }
            if thread.request_recipient_id != actor {
                return Err(PgRwError::Forbidden(REQUEST_RECIPIENT_ONLY_MSG.into()));
            }
            require_active_user(&client, &other_user_id).await?;
            require_unblocked(&client, &actor, &other_user_id).await?;
            tx.execute(sql::UPDATE_ACCEPT_REQUEST_SQL, &[&tid])
                .await
                .map_err(|e| map_pg_error(e, PgErrorContext::General))?;
            tx.execute(sql::UPDATE_UNARCHIVE_ALL_PARTICIPANTS_SQL, &[&tid])
                .await
                .map_err(|e| map_pg_error(e, PgErrorContext::General))?;
            load_thread_detail(&client, &actor, &tid, None, DEFAULT_THREAD_DETAIL_LIMIT).await
        })
    })
    .map_err(MessagingPgError::from)
}

/// `POST /api/messages/requests/:threadId/decline`
pub fn decline_request(
    pool: &PgRwPool,
    actor_user_id: &str,
    thread_id: &str,
) -> Result<Value, MessagingPgError> {
    let actor = require_non_empty_actor(actor_user_id)?;
    let tid = validate_id(thread_id)?;
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let client = PgRwClient::Tx(tx);
            require_active_user(&client, &actor).await?;
            let thread = lock_thread(tx, &actor, &tid).await?;
            if thread.state != "pending" {
                return Err(conflict_err(INVALID_STATE_MSG));
            }
            if thread.request_recipient_id != actor {
                return Err(PgRwError::Forbidden(REQUEST_RECIPIENT_ONLY_MSG.into()));
            }
            tx.execute(sql::UPDATE_DECLINE_REQUEST_SQL, &[&tid])
                .await
                .map_err(|e| map_pg_error(e, PgErrorContext::General))?;
            tx.execute(sql::UPDATE_ARCHIVE_SELF_ON_DECLINE_SQL, &[&tid, &actor])
                .await
                .map_err(|e| map_pg_error(e, PgErrorContext::General))?;
            Ok(json!({ "ok": true, "threadId": tid }))
        })
    })
    .map_err(MessagingPgError::from)
}

/// `POST /api/messages/threads/:threadId/messages`
pub fn send_message(
    pool: &PgRwPool,
    actor_user_id: &str,
    thread_id: &str,
    input: &SendMessageInput,
) -> Result<Value, MessagingPgError> {
    let actor = require_non_empty_actor(actor_user_id)?;
    let tid = validate_id(thread_id)?;
    let text = normalize_text(&input.text, MESSAGE_TEXT_MAX_CHARS)?;
    let msg_type = input.msg_type;
    let context_id = input.context_id.as_deref().map(validate_id).transpose()?;
    let _context_label = validate_optional_context_label(input.context_label.as_deref())?;
    if msg_type != MessageKind::Text && context_id.is_none() {
        return Err(MessagingPgError::BadRequest(CARD_CONTEXT_REQUIRED_MSG.into()));
    }
    let message_id = random_uuid_v4();

    let exit = pool
        .with_rw_tx(move |tx| {
            Box::pin(async move {
                let client = PgRwClient::Tx(tx);
                require_active_user(&client, &actor).await?;
                lock_actor_rate_limit(tx, &actor).await?;
                let (thread, other_user_id) = lock_pair_then_thread(tx, &actor, &tid).await?;
                if thread.state != "active" {
                    return Err(conflict_err(INVALID_STATE_MSG));
                }
                require_active_user(&client, &other_user_id).await?;
                require_unblocked(&client, &actor, &other_user_id).await?;
                if let Some((reason, retry_after_secs)) =
                    check_message_rate_limits(tx, &actor, &tid, &text).await?
                {
                    return Ok(MessagingTxExit::RateLimited {
                        reason,
                        retry_after_secs,
                    });
                }

                let metadata_text = if msg_type == MessageKind::Text {
                    "{}".to_string()
                } else {
                    let ctx_kind = if msg_type == MessageKind::WorkCard {
                        "work"
                    } else {
                        "project"
                    };
                    let proj =
                        resolve_context(&client, &actor, &other_user_id, ctx_kind, context_id.as_deref())
                            .await?;
                    serde_json::to_string(&json!({ "context": proj }))
                        .map_err(|_| PgRwError::Unavailable(STORE_UNAVAILABLE_MSG.into()))?
                };
                let msg_type_str = msg_type.as_str();
                let row = tx
                    .query_opt(
                        sql::INSERT_MESSAGE_RETURNING_SQL,
                        &[&message_id, &tid, &actor, &msg_type_str, &text, &metadata_text],
                    )
                    .await
                    .map_err(|e| map_pg_error(e, PgErrorContext::General))?
                    .ok_or_else(|| PgRwError::NotFound(MESSAGE_NOT_FOUND_MSG.into()))?;
                tx.execute(sql::UPDATE_THREAD_LAST_MESSAGE_SQL, &[&tid])
                    .await
                    .map_err(|e| map_pg_error(e, PgErrorContext::General))?;
                tx.execute(sql::UPDATE_PARTICIPANTS_ON_SEND_SQL, &[&tid, &actor, &message_id])
                    .await
                    .map_err(|e| map_pg_error(e, PgErrorContext::General))?;

                let id: String = row.try_get(0).map_err(decode_err)?;
                let ret_tid: String = row.try_get(1).map_err(decode_err)?;
                let sender_id: Option<String> = row.try_get(2).map_err(decode_err)?;
                let ret_type: String = row.try_get(3).map_err(decode_err)?;
                let ret_body: String = row.try_get(4).map_err(decode_err)?;
                let ret_metadata_raw: String = row.try_get(5).map_err(decode_err)?;
                let created_at: String = row.try_get(6).map_err(decode_err)?;
                let deleted_at: Option<String> = row.try_get(7).map_err(decode_err)?;
                let metadata = decode_json_object_text(&ret_metadata_raw);
                Ok(MessagingTxExit::Done(project_message_json(
                    &MessageProjectionInput {
                        id: &id,
                        thread_id: &ret_tid,
                        sender_id: sender_id.as_deref(),
                        msg_type: &ret_type,
                        body: &ret_body,
                        metadata: &metadata,
                        created_at: &created_at,
                        deleted_at: deleted_at.as_deref(),
                        actor_user_id: &actor,
                        other_has_read: false,
                        other_read_receipt: true,
                        include_receipt: false,
                    },
                )))
            })
        })
        .map_err(MessagingPgError::from)?;
    exit.into_result()
}
