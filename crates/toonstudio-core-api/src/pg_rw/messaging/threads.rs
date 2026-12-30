#![forbid(unsafe_code)]
//! 회원 메시지 스레드 조회·키셋 페이지네이션·읽음·보관·음소거·미읽음 집계(6개 라우트).

use serde_json::{json, Value};
use tokio_postgres::Row;

use super::directory_moderation::{project_user, require_active_user};
use super::sql;
use super::{
    conflict_err, decode_err, decode_json_object_text, map_pg_error, require_non_empty_actor,
    validate_id, validate_iso8601_offset_datetime, GetThreadQuery, ListThreadsQuery,
    MessagingPgError, PgErrorContext, ThreadListTab, DELETED_MESSAGE_BODY, INVALID_REQUEST_MSG,
    INVALID_STATE_MSG, MAX_THREAD_DETAIL_LIMIT, MAX_THREAD_LIST_LIMIT, MAX_THREAD_LIST_OFFSET,
    MEMBERSHIP_FORBIDDEN_MSG, MESSAGE_NOT_FOUND_MSG, THREAD_NOT_FOUND_MSG,
};
use crate::http_types::percent_encode_component;
use crate::pg_rw::{PgRwClient, PgRwError, PgRwPool};

#[derive(Debug, Clone)]
pub struct MessageProjectionInput<'a> {
    pub id: &'a str,
    pub thread_id: &'a str,
    pub sender_id: Option<&'a str>,
    pub msg_type: &'a str,
    pub body: &'a str,
    pub metadata: &'a Value,
    pub created_at: &'a str,
    pub deleted_at: Option<&'a str>,
    pub actor_user_id: &'a str,
    pub other_has_read: bool,
    pub other_read_receipt: bool,
    pub include_receipt: bool,
}

pub fn message_type_for_context(context_type: &str) -> &'static str {
    match context_type {
        "work" => "work_card",
        "project" => "project_card",
        _ => "text",
    }
}

fn context_href(
    context_type: &str,
    context_id: Option<&str>,
    other_user_id: &str,
) -> Option<String> {
    match context_type {
        "profile" => Some(format!("/u/{}", percent_encode_component(other_user_id))),
        "work" => context_id.map(|id| format!("/showcase/work/{}", percent_encode_component(id))),
        "project" => context_id.map(|id| format!("/studio/work/{}", percent_encode_component(id))),
        _ => None,
    }
}

pub fn thread_context_for_viewer(
    context_type: &str,
    context_id: Option<&str>,
    context_label: &str,
    other_user: &Value,
) -> Value {
    let other_id = other_user["id"].as_str().unwrap_or("");
    if context_type == "profile" {
        return json!({
            "type": "profile",
            "id": other_id,
            "label": other_user["name"].as_str().unwrap_or(other_id),
            "href": context_href("profile", Some(other_id), other_id),
        });
    }
    json!({
        "type": context_type,
        "id": context_id,
        "label": context_label,
        "href": context_href(context_type, context_id, other_id),
    })
}

pub fn project_message_json(msg: &MessageProjectionInput<'_>) -> Value {
    let mine = msg.sender_id == Some(msg.actor_user_id);
    let read_by_other =
        msg.include_receipt && mine && msg.other_read_receipt && msg.other_has_read;
    let deleted = msg.deleted_at.is_some();
    json!({
        "id": msg.id,
        "threadId": msg.thread_id,
        "senderId": msg.sender_id,
        "type": msg.msg_type,
        "body": if deleted { DELETED_MESSAGE_BODY } else { msg.body },
        "metadata": if deleted { crate::http_types::json_empty_object() } else { msg.metadata.clone() },
        "createdAt": msg.created_at,
        "deletedAt": msg.deleted_at,
        "mine": mine,
        "readByOther": read_by_other,
    })
}

fn decode_thread_summary(row: &Row, actor_user_id: &str) -> Result<Value, PgRwError> {
    let id: String = row.try_get(0).map_err(decode_err)?;
    let state: String = row.try_get(1).map_err(decode_err)?;
    let category: String = row.try_get(2).map_err(decode_err)?;
    let context_type: String = row.try_get(3).map_err(decode_err)?;
    let context_id: Option<String> = row.try_get(4).map_err(decode_err)?;
    let context_label: String = row.try_get(5).map_err(decode_err)?;
    let created_by: String = row.try_get(6).map_err(decode_err)?;
    let request_recipient_id: String = row.try_get(7).map_err(decode_err)?;
    let created_at: String = row.try_get(10).map_err(decode_err)?;
    let updated_at: String = row.try_get(11).map_err(decode_err)?;
    let last_message_at: String = row.try_get(12).map_err(decode_err)?;
    let archived_at: Option<String> = row.try_get(13).map_err(decode_err)?;
    let muted_until: Option<String> = row.try_get(14).map_err(decode_err)?;
    let other_id: String = row.try_get(15).map_err(decode_err)?;
    let other_name: Option<String> = row.try_get(16).map_err(decode_err)?;
    let other_image: Option<String> = row.try_get(17).map_err(decode_err)?;
    let other_avatar: Option<String> = row.try_get(18).map_err(decode_err)?;
    let other_status: String = row.try_get(19).map_err(decode_err)?;
    let unread: i64 = row.try_get(20).map_err(decode_err)?;
    let blocked: bool = row.try_get(21).map_err(decode_err)?;
    let last_msg_id: Option<String> = row.try_get(22).map_err(decode_err)?;
    let last_sender_id: Option<String> = row.try_get(23).map_err(decode_err)?;
    let last_type: Option<String> = row.try_get(24).map_err(decode_err)?;
    let last_body: Option<String> = row.try_get(25).map_err(decode_err)?;
    let last_created_at: Option<String> = row.try_get(26).map_err(decode_err)?;
    let last_deleted_at: Option<String> = row.try_get(27).map_err(decode_err)?;

    let other_user = project_user(
        &other_id,
        other_name.as_deref(),
        other_image.as_deref(),
        other_avatar.as_deref(),
        &other_status,
    );
    let last_message = match (last_msg_id, last_type, last_body, last_created_at) {
        (Some(mid), Some(mtype), Some(mbody), Some(mcreated)) => Some(json!({
            "id": mid,
            "senderId": last_sender_id,
            "type": mtype,
            "body": if last_deleted_at.is_some() { DELETED_MESSAGE_BODY } else { mbody.as_str() },
            "createdAt": mcreated,
            "deletedAt": last_deleted_at,
        })),
        _ => None,
    };

    Ok(json!({
        "id": id,
        "state": state,
        "category": category,
        "context": thread_context_for_viewer(&context_type, context_id.as_deref(), &context_label, &other_user),
        "otherUser": other_user,
        "createdByMe": created_by == actor_user_id,
        "incomingRequest": state == "pending" && request_recipient_id == actor_user_id,
        "canReply": state == "active" && !blocked,
        "blocked": blocked,
        "archivedAt": archived_at,
        "mutedUntil": muted_until,
        "unreadCount": unread.max(0),
        "lastMessage": last_message,
        "createdAt": created_at,
        "updatedAt": updated_at,
        "lastMessageAt": last_message_at,
    }))
}

pub(super) async fn require_participant(
    client: &PgRwClient<'_>,
    actor_user_id: &str,
    thread_id: &str,
) -> Result<(), PgRwError> {
    let found = client
        .query_opt(sql::CHECK_PARTICIPANT_SQL, &[&thread_id, &actor_user_id])
        .await
        .map_err(|e| map_pg_error(e, PgErrorContext::ParticipantScoped))?;
    if found.is_none() {
        return Err(PgRwError::Forbidden(MEMBERSHIP_FORBIDDEN_MSG.into()));
    }
    Ok(())
}

pub(super) async fn load_thread_detail(
    client: &PgRwClient<'_>,
    actor_user_id: &str,
    thread_id: &str,
    before: Option<&str>,
    limit: usize,
) -> Result<Value, PgRwError> {
    require_participant(client, actor_user_id, thread_id).await?;
    let summary_row = client
        .query_opt(sql::GET_THREAD_SUMMARY_SQL, &[&actor_user_id, &thread_id])
        .await
        .map_err(|e| map_pg_error(e, PgErrorContext::General))?
        .ok_or_else(|| PgRwError::NotFound(THREAD_NOT_FOUND_MSG.into()))?;
    let summary = decode_thread_summary(&summary_row, actor_user_id)?;

    let fetch_limit = i64::try_from(limit.saturating_add(1)).unwrap_or(51);
    let rows = match before {
        Some(cursor_id) => {
            if client
                .query_opt(sql::CHECK_CURSOR_MESSAGE_SQL, &[&thread_id, &cursor_id])
                .await
                .map_err(|e| map_pg_error(e, PgErrorContext::General))?
                .is_none()
            {
                return Err(PgRwError::NotFound(MESSAGE_NOT_FOUND_MSG.into()));
            }
            client
                .query(
                    sql::LIST_THREAD_MESSAGES_BEFORE_SQL,
                    &[&thread_id, &actor_user_id, &fetch_limit, &cursor_id],
                )
                .await
                .map_err(|e| map_pg_error(e, PgErrorContext::General))?
        }
        None => client
            .query(
                sql::LIST_THREAD_MESSAGES_SQL,
                &[&thread_id, &actor_user_id, &fetch_limit],
            )
            .await
            .map_err(|e| map_pg_error(e, PgErrorContext::General))?,
    };

    let has_more = rows.len() > limit;
    let page = &rows[..rows.len().min(limit)];
    let next_before: Option<String> = if has_more {
        page.last()
            .map(|r| r.try_get(0).map_err(decode_err))
            .transpose()?
    } else {
        None
    };

    let mut messages = Vec::with_capacity(page.len());
    for row in page.iter().rev() {
        let id: String = row.try_get(0).map_err(decode_err)?;
        let tid: String = row.try_get(1).map_err(decode_err)?;
        let sender_id: Option<String> = row.try_get(2).map_err(decode_err)?;
        let msg_type: String = row.try_get(3).map_err(decode_err)?;
        let body: String = row.try_get(4).map_err(decode_err)?;
        let metadata_raw: String = row.try_get(5).map_err(decode_err)?;
        let created_at: String = row.try_get(6).map_err(decode_err)?;
        let deleted_at: Option<String> = row.try_get(7).map_err(decode_err)?;
        let other_has_read: bool = row.try_get(8).map_err(decode_err)?;
        let other_read_receipt: bool = row.try_get(9).map_err(decode_err)?;
        let metadata = decode_json_object_text(&metadata_raw);
        messages.push(project_message_json(&MessageProjectionInput {
            id: &id,
            thread_id: &tid,
            sender_id: sender_id.as_deref(),
            msg_type: &msg_type,
            body: &body,
            metadata: &metadata,
            created_at: &created_at,
            deleted_at: deleted_at.as_deref(),
            actor_user_id,
            other_has_read,
            other_read_receipt,
            include_receipt: true,
        }));
    }

    Ok(json!({
        "thread": summary,
        "messages": messages,
        "nextBefore": next_before,
    }))
}

pub(super) fn list_threads_sql_for_tab(tab: ThreadListTab) -> &'static str {
    match tab {
        ThreadListTab::Active => sql::LIST_THREADS_ACTIVE_SQL,
        ThreadListTab::Requests => sql::LIST_THREADS_REQUESTS_SQL,
        ThreadListTab::Archived => sql::LIST_THREADS_ARCHIVED_SQL,
        ThreadListTab::All => sql::LIST_THREADS_ALL_SQL,
    }
}

/// `GET /api/messages/threads`
pub fn list_threads(
    pool: &PgRwPool,
    actor_user_id: &str,
    query: &ListThreadsQuery,
) -> Result<Value, MessagingPgError> {
    let actor = require_non_empty_actor(actor_user_id)?;
    if !(1..=MAX_THREAD_LIST_LIMIT).contains(&query.limit) || query.offset > MAX_THREAD_LIST_OFFSET
    {
        return Err(MessagingPgError::BadRequest(INVALID_REQUEST_MSG.into()));
    }
    let sql_text = list_threads_sql_for_tab(query.tab);
    let limit = i64::try_from(query.limit).unwrap_or(30);
    let offset = i64::try_from(query.offset).unwrap_or(0);
    pool.with_query_client(move |client| {
        Box::pin(async move {
            require_active_user(&client, &actor).await?;
            let rows = client
                .query(sql_text, &[&actor, &limit, &offset])
                .await
                .map_err(|e| map_pg_error(e, PgErrorContext::General))?;
            let mut items = Vec::with_capacity(rows.len());
            for row in &rows {
                items.push(decode_thread_summary(row, &actor)?);
            }
            Ok(json!({ "items": items }))
        })
    })
    .map_err(MessagingPgError::from)
}

/// `GET /api/messages/threads/:threadId`
pub fn get_thread(
    pool: &PgRwPool,
    actor_user_id: &str,
    thread_id: &str,
    query: &GetThreadQuery,
) -> Result<Value, MessagingPgError> {
    let actor = require_non_empty_actor(actor_user_id)?;
    let tid = validate_id(thread_id)?;
    let before = query.before.as_deref().map(validate_id).transpose()?;
    if !(1..=MAX_THREAD_DETAIL_LIMIT).contains(&query.limit) {
        return Err(MessagingPgError::BadRequest(INVALID_REQUEST_MSG.into()));
    }
    let limit = query.limit;
    pool.with_query_client(move |client| {
        Box::pin(async move {
            require_active_user(&client, &actor).await?;
            load_thread_detail(&client, &actor, &tid, before.as_deref(), limit).await
        })
    })
    .map_err(MessagingPgError::from)
}

/// `POST /api/messages/threads/:threadId/read`
pub fn mark_read(
    pool: &PgRwPool,
    actor_user_id: &str,
    thread_id: &str,
    message_id: Option<&str>,
) -> Result<Value, MessagingPgError> {
    let actor = require_non_empty_actor(actor_user_id)?;
    let tid = validate_id(thread_id)?;
    let mid = message_id.map(validate_id).transpose()?;
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let client = PgRwClient::Tx(tx);
            require_active_user(&client, &actor).await?;
            require_participant(&client, &actor, &tid).await?;
            let target_id: Option<String> = match mid {
                Some(explicit) => {
                    if tx
                        .query_opt(sql::CHECK_CURSOR_MESSAGE_SQL, &[&tid, &explicit])
                        .await
                        .map_err(|e| map_pg_error(e, PgErrorContext::General))?
                        .is_none()
                    {
                        return Err(PgRwError::NotFound(MESSAGE_NOT_FOUND_MSG.into()));
                    }
                    Some(explicit)
                }
                None => tx
                    .query_opt(sql::SELECT_LATEST_MESSAGE_ID_SQL, &[&tid])
                    .await
                    .map_err(|e| map_pg_error(e, PgErrorContext::General))?
                    .map(|r| r.try_get(0).map_err(decode_err))
                    .transpose()?,
            };
            let row = tx
                .query_opt(sql::UPDATE_MARK_READ_SQL, &[&tid, &target_id, &actor])
                .await
                .map_err(|e| map_pg_error(e, PgErrorContext::ParticipantScoped))?
                .ok_or_else(|| PgRwError::Forbidden(MEMBERSHIP_FORBIDDEN_MSG.into()))?;
            let saved_message_id: Option<String> = row.try_get(0).map_err(decode_err)?;
            let read_at: String = row.try_get(1).map_err(decode_err)?;
            Ok(json!({ "threadId": tid, "messageId": saved_message_id, "readAt": read_at }))
        })
    })
    .map_err(MessagingPgError::from)
}

/// `POST /api/messages/threads/:threadId/archive`
pub fn archive_thread(
    pool: &PgRwPool,
    actor_user_id: &str,
    thread_id: &str,
    archived: bool,
) -> Result<Value, MessagingPgError> {
    let actor = require_non_empty_actor(actor_user_id)?;
    let tid = validate_id(thread_id)?;
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let client = PgRwClient::Tx(tx);
            require_active_user(&client, &actor).await?;
            require_participant(&client, &actor, &tid).await?;
            let row = tx
                .query_opt(sql::UPDATE_ARCHIVE_THREAD_SQL, &[&tid, &actor, &archived])
                .await
                .map_err(|e| map_pg_error(e, PgErrorContext::ParticipantScoped))?
                .ok_or_else(|| PgRwError::Forbidden(MEMBERSHIP_FORBIDDEN_MSG.into()))?;
            let archived_at: Option<String> = row.try_get(0).map_err(decode_err)?;
            Ok(json!({ "threadId": tid, "archivedAt": archived_at }))
        })
    })
    .map_err(MessagingPgError::from)
}

/// `POST /api/messages/threads/:threadId/mute`
pub fn mute_thread(
    pool: &PgRwPool,
    actor_user_id: &str,
    thread_id: &str,
    until: Option<&str>,
) -> Result<Value, MessagingPgError> {
    let actor = require_non_empty_actor(actor_user_id)?;
    let tid = validate_id(thread_id)?;
    let until_validated = until.map(validate_iso8601_offset_datetime).transpose()?;
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let client = PgRwClient::Tx(tx);
            require_active_user(&client, &actor).await?;
            require_participant(&client, &actor, &tid).await?;
            if let Some(ts_str) = until_validated.as_deref() {
                let check = tx
                    .query_one(sql::CHECK_MUTE_WINDOW_SQL, &[&ts_str])
                    .await
                    .map_err(|e| map_pg_error(e, PgErrorContext::General))?;
                let valid: bool = check.try_get(0).map_err(decode_err)?;
                if !valid {
                    return Err(conflict_err(INVALID_STATE_MSG));
                }
            }
            let row = tx
                .query_opt(sql::UPDATE_MUTE_THREAD_SQL, &[&tid, &actor, &until_validated])
                .await
                .map_err(|e| map_pg_error(e, PgErrorContext::ParticipantScoped))?
                .ok_or_else(|| PgRwError::Forbidden(MEMBERSHIP_FORBIDDEN_MSG.into()))?;
            let muted_until: Option<String> = row.try_get(0).map_err(decode_err)?;
            Ok(json!({ "threadId": tid, "mutedUntil": muted_until }))
        })
    })
    .map_err(MessagingPgError::from)
}

/// `GET /api/messages/unread-count`
pub fn unread_count(pool: &PgRwPool, actor_user_id: &str) -> Result<Value, MessagingPgError> {
    let actor = require_non_empty_actor(actor_user_id)?;
    pool.with_query_client(move |client| {
        Box::pin(async move {
            require_active_user(&client, &actor).await?;
            let row = client
                .query_opt(sql::SELECT_UNREAD_COUNT_SQL, &[&actor])
                .await
                .map_err(|e| map_pg_error(e, PgErrorContext::General))?;
            let (messages, requests) = match row {
                Some(r) => (
                    r.try_get::<_, i64>(0).map_err(decode_err)?.max(0),
                    r.try_get::<_, i64>(1).map_err(decode_err)?.max(0),
                ),
                None => (0, 0),
            };
            Ok(json!({
                "messages": messages,
                "requests": requests,
                "total": messages.saturating_add(requests),
            }))
        })
    })
    .map_err(MessagingPgError::from)
}
