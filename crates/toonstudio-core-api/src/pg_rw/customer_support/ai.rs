#![forbid(unsafe_code)]
//! `public.customer_support_*` AI 예약·완료·무료 안내 저장 및 일/월 사용량 집계.

use crate::crypto::random_uuid_v4;
use crate::pg_rw::{PgRwError, PgRwPool};

use super::sql;
use super::{
    ai_context_messages, ai_reserved_tokens, bucket_from_row, conflict, decode_err,
    evaluate_ai_budget, insert_assistant_and_clear_lease_tx, locked_conversation_tx, map_pg_error,
    message_from_row, parse_u64_sum, require_non_empty_user, require_operator_client, require_uuid,
    AiReservation, PgErrorContext, SaveReplyOutcome, SupportAiBudgetLimits, SupportAiUsage,
    AI_BUSY_RETRY_MSG, AI_STATUS_ONLY_MSG, MAX_CONVERSATION_MESSAGES, NO_NEW_QUESTION_MSG,
};

pub fn ai_usage(pool: &PgRwPool, actor_id: &str) -> Result<SupportAiUsage, PgRwError> {
    let actor = require_non_empty_user(actor_id)?;
    pool.with_query_client(move |client| {
        Box::pin(async move {
            require_operator_client(&client, &actor).await?;
            let row = client
                .query_opt(sql::AI_USAGE_SQL, &[])
                .await
                .map_err(|e| map_pg_error(e, PgErrorContext::General))?;
            let Some(row) = row else {
                return Ok(SupportAiUsage {
                    today_requests: 0,
                    today_tokens: 0,
                    month_requests: 0,
                    month_tokens: 0,
                });
            };
            let today_req: i32 = row.try_get(0).map_err(decode_err)?;
            let today_tok: String = row.try_get(1).map_err(decode_err)?;
            let month_req: i32 = row.try_get(2).map_err(decode_err)?;
            let month_tok: String = row.try_get(3).map_err(decode_err)?;
            Ok(SupportAiUsage {
                today_requests: today_req.max(0) as u64,
                today_tokens: parse_u64_sum(&today_tok),
                month_requests: month_req.max(0) as u64,
                month_tokens: parse_u64_sum(&month_tok),
            })
        })
    })
}

pub fn check_retry_preconditions(
    pool: &PgRwPool,
    actor_id: &str,
    conversation_id: &str,
) -> Result<(), PgRwError> {
    let actor = require_non_empty_user(actor_id)?;
    let cid = require_uuid(conversation_id)?;
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let conv = locked_conversation_tx(tx, &cid, Some(actor.as_str())).await?;
            if conv.status != "ai" {
                return Err(conflict(AI_STATUS_ONLY_MSG));
            }
            let last_role = tx
                .query_opt(sql::SELECT_LAST_MESSAGE_ROLE_SQL, &[&cid])
                .await
                .map_err(|e| map_pg_error(e, PgErrorContext::ConversationScoped))?
                .map(|r| r.try_get::<_, String>(0))
                .transpose()
                .map_err(decode_err)?;
            if last_role.as_deref() != Some("user") {
                return Err(conflict(NO_NEW_QUESTION_MSG));
            }
            Ok(())
        })
    })
}

pub fn reserve_ai(
    pool: &PgRwPool,
    conversation_id: &str,
    owner_id: &str,
    limits: &SupportAiBudgetLimits,
) -> Result<AiReservation, PgRwError> {
    let owner = require_non_empty_user(owner_id)?;
    let cid = require_uuid(conversation_id)?;
    let lim = limits.clone();
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let conv = locked_conversation_tx(tx, &cid, Some(owner.as_str())).await?;
            if conv.status != "ai" {
                return Err(conflict(AI_STATUS_ONLY_MSG));
            }
            if conv.ai_lease_active {
                return Ok(AiReservation::Busy {
                    code: "SUPPORT_AI_BUSY",
                    message: AI_BUSY_RETRY_MSG,
                });
            }
            let rows = tx
                .query(sql::LIST_MESSAGES_FOR_AI_SQL, &[&cid])
                .await
                .map_err(|e| map_pg_error(e, PgErrorContext::ConversationScoped))?;
            let mut messages = Vec::with_capacity(rows.len());
            for row in &rows {
                messages.push(message_from_row(row)?);
            }
            if messages.last().is_none_or(|m| m.role != "user") {
                return Err(conflict(NO_NEW_QUESTION_MSG));
            }
            tx.execute(sql::ADVISORY_LOCK_AI_BUDGET_SQL, &[])
                .await
                .map_err(|e| map_pg_error(e, PgErrorContext::ConversationScoped))?;
            let day_row = tx
                .query_one(sql::COUNT_AI_DAY_ATTEMPTS_SQL, &[&owner])
                .await
                .map_err(|e| map_pg_error(e, PgErrorContext::ConversationScoped))?;
            let month_row = tx
                .query_one(sql::COUNT_AI_MONTH_ATTEMPTS_SQL, &[&owner])
                .await
                .map_err(|e| map_pg_error(e, PgErrorContext::ConversationScoped))?;
            let context = ai_context_messages(&messages);
            let reserved_tokens = ai_reserved_tokens(&context);
            if let Some((code, message)) = evaluate_ai_budget(
                bucket_from_row(&day_row)?,
                bucket_from_row(&month_row)?,
                reserved_tokens,
                &lim,
            ) {
                return Ok(AiReservation::Limit { code, message });
            }
            let lease = random_uuid_v4();
            let reserved_i32 =
                i32::try_from(reserved_tokens.min(i32::MAX as u64)).unwrap_or(i32::MAX);
            tx.execute(
                sql::INSERT_AI_ATTEMPT_SQL,
                &[&lease, &cid, &owner, &reserved_i32],
            )
            .await
            .map_err(|e| map_pg_error(e, PgErrorContext::ConversationScoped))?;
            tx.execute(sql::UPDATE_CONVERSATION_SET_LEASE_SQL, &[&cid, &lease])
                .await
                .map_err(|e| map_pg_error(e, PgErrorContext::ConversationScoped))?;
            Ok(AiReservation::Reserved { lease, messages })
        })
    })
}

pub fn finish_ai(
    pool: &PgRwPool,
    conversation_id: &str,
    lease: &str,
    content: Option<&str>,
) -> Result<(), PgRwError> {
    let cid = require_uuid(conversation_id)?;
    let lease_id = require_uuid(lease)?;
    let reply = content.filter(|s| !s.is_empty()).map(str::to_string);
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let conv = locked_conversation_tx(tx, &cid, None).await?;
            if conv.ai_lease.as_deref() != Some(lease_id.as_str()) || conv.status != "ai" {
                return Ok(());
            }
            if let Some(text) = reply {
                insert_assistant_and_clear_lease_tx(tx, &cid, &lease_id, &text).await?;
            } else {
                tx.execute(sql::UPDATE_CONVERSATION_CLEAR_LEASE_SQL, &[&cid])
                    .await
                    .map_err(|e| map_pg_error(e, PgErrorContext::ConversationScoped))?;
            }
            Ok(())
        })
    })
}

pub fn save_assistant_message(
    pool: &PgRwPool,
    conversation_id: &str,
    owner_id: &str,
    content: &str,
) -> Result<bool, PgRwError> {
    let owner = require_non_empty_user(owner_id)?;
    let cid = require_uuid(conversation_id)?;
    let text = content.to_string();
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let conv = locked_conversation_tx(tx, &cid, Some(owner.as_str())).await?;
            if conv.status != "ai" || conv.ai_lease_active {
                return Ok(false);
            }
            let count_row = tx
                .query_one(sql::COUNT_MESSAGES_SQL, &[&cid])
                .await
                .map_err(|e| map_pg_error(e, PgErrorContext::ConversationScoped))?;
            let count: i32 = count_row.try_get(0).map_err(decode_err)?;
            if count >= MAX_CONVERSATION_MESSAGES {
                return Ok(false);
            }
            let client_msg_id = random_uuid_v4();
            insert_assistant_and_clear_lease_tx(tx, &cid, &client_msg_id, &text).await?;
            Ok(true)
        })
    })
}

pub fn save_assistant_reply_if_unanswered(
    pool: &PgRwPool,
    conversation_id: &str,
    owner_id: &str,
    content: &str,
) -> Result<SaveReplyOutcome, PgRwError> {
    let owner = require_non_empty_user(owner_id)?;
    let cid = require_uuid(conversation_id)?;
    let text = content.to_string();
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let conv = locked_conversation_tx(tx, &cid, Some(owner.as_str())).await?;
            if conv.status != "ai" || conv.ai_lease_active {
                return Ok(SaveReplyOutcome::Skipped);
            }
            let last_role = tx
                .query_opt(sql::SELECT_LAST_MESSAGE_ROLE_SQL, &[&cid])
                .await
                .map_err(|e| map_pg_error(e, PgErrorContext::ConversationScoped))?
                .map(|r| r.try_get::<_, String>(0))
                .transpose()
                .map_err(decode_err)?;
            if last_role.as_deref() != Some("user") {
                return Ok(SaveReplyOutcome::AlreadyAnswered);
            }
            let count_row = tx
                .query_one(sql::COUNT_MESSAGES_SQL, &[&cid])
                .await
                .map_err(|e| map_pg_error(e, PgErrorContext::ConversationScoped))?;
            let count: i32 = count_row.try_get(0).map_err(decode_err)?;
            if count >= MAX_CONVERSATION_MESSAGES {
                return Ok(SaveReplyOutcome::Skipped);
            }
            let client_msg_id = random_uuid_v4();
            insert_assistant_and_clear_lease_tx(tx, &cid, &client_msg_id, &text).await?;
            Ok(SaveReplyOutcome::Saved)
        })
    })
}
