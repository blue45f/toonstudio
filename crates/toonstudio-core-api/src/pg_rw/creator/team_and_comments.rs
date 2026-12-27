#![forbid(unsafe_code)]
//! `creator_work_team_comment_*` PostgreSQL 17 직접 R/W 저장소 (`0010`, `0011`, `0016`, `0100`, `0166`, `0169`).
//!
//! - 스레드 목록 조회는 `with_client` + `IsolationLevel::RepeatableRead` 읽기 전용 스냅샷을 사용한다.
//! - 조인이 포함된 잠금 쿼리는 `FOR UPDATE OF work`를 명시하고 `"user" FOR SHARE`를 먼저 획득한다.

use serde_json::{json, Value};
use tokio_postgres::Row;

use crate::crypto::random_uuid_v4;
use crate::pg_rw::creator::{
    begin_tx, clamp_limit, conflict_with_code, decode_err, finish_tx, is_sha256_hex,
    map_creator_pg_error, normalize_id, normalize_non_empty_text,
    require_active_user_for_share_tx, require_actor_id, ERR_CODE_CONCURRENT_MODIFICATION,
    ERR_CODE_IDEMPOTENCY_CONFLICT, FORBIDDEN_MSG, INVALID_INPUT_MSG, MAX_ID_UTF16_LEN,
    MAX_MUTATION_ID_UTF16_LEN, WORK_NOT_FOUND_MSG,
};
use crate::pg_rw::{PgRwError, PgRwPool};

pub use super::collaborators::{
    change_collaborator_role, invite_collaborator, is_valid_collaborator_role,
    list_collaboration_events, list_collaborators, remove_collaborator,
    respond_collaborator_invite, READ_ISOLATION_LEVEL,
};
use super::collaborators::{
    can_comment, can_edit_internal, LOCK_WORK_ACCESS_FOR_UPDATE_SQL, SELECT_WORK_ACCESS_RR_SQL,
};

pub const MAX_COMMENT_BODY_CHARS: usize = 4_000;
pub const MAX_ANCHOR_ID_CHARS: usize = 120;
pub const MAX_MENTIONS: usize = 20;

const THREAD_NOT_FOUND_MSG: &str = "검토 댓글 스레드를 찾을 수 없어요.";
const IDEMPOTENCY_CONFLICT_MSG: &str = "같은 요청 식별자로 다른 댓글 내용이 전송되었어요.";
const STALE_SEQUENCE_MSG: &str = "새 활동이 추가되어 위치 이동을 적용할 수 없어요.";

const LIST_COMMENT_THREADS_RR_SQL: &str = r#"SELECT t."id"::text, t."workId"::text, t."anchor", t."status"::text, t."visibility"::text, t."target", t."createdBy"::text, t."resolvedBy"::text, to_char((t."resolvedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), t."lastActivitySequence"::int8, COALESCE(rd."lastReadActivitySequence", 0)::int8, (SELECT count(*)::int8 FROM public."creator_work_team_comment_message" AS m WHERE m."threadId" = t."id"), to_char((t."createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char((t."updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM public."creator_work_team_comment_thread" AS t LEFT JOIN public."creator_work_team_comment_read" AS rd ON rd."threadId" = t."id" AND rd."userId" = $2::text WHERE t."workId" = $1::text AND ($3::bool OR t."visibility" = 'external') AND ($4::text = '' OR t."status" = $4::text) ORDER BY t."updatedAt" DESC, t."id" DESC LIMIT $5::int8"#;
const FIND_MUTATION_RECEIPT_SQL: &str = r#"SELECT "operation"::text, "requestHash"::text, "response" FROM public."creator_work_team_comment_mutation" WHERE "workId" = $1::text AND "actorUserId" = $2::text AND "mutationId" = $3::text LIMIT 1"#;
const INSERT_THREAD_SQL: &str = r#"INSERT INTO public."creator_work_team_comment_thread" ("id", "workId", "anchor", "status", "visibility", "target", "createdBy", "lastActivitySequence", "createdAt", "updatedAt") VALUES ($1::text, $2::text, $3::jsonb, 'open', $4::text, $5::jsonb, $6::text, 0, now(), now())"#;
const INSERT_MESSAGE_SQL: &str = r#"INSERT INTO public."creator_work_team_comment_message" ("id", "threadId", "authorUserId", "body", "mentions", "createdAt") VALUES ($1::text, $2::text, $3::text, $4::text, $5::jsonb, now()) RETURNING to_char(("createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;
const INSERT_ACTIVITY_SQL: &str = r#"INSERT INTO public."creator_work_team_comment_activity" ("id", "workId", "threadId", "actorUserId", "messageId", "action", "createdAt") VALUES ($1::text, $2::text, $3::text, $4::text, $5::text, $6::text, now()) RETURNING "sequence"::int8, to_char(("createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;
const BUMP_THREAD_SEQ_SQL: &str = r#"UPDATE public."creator_work_team_comment_thread" SET "lastActivitySequence" = $2::int8, "updatedAt" = now() WHERE "id" = $1::text"#;
const INSERT_MUTATION_RECEIPT_SQL: &str = r#"INSERT INTO public."creator_work_team_comment_mutation" ("workId", "actorUserId", "mutationId", "operation", "requestHash", "threadId", "messageId", "response", "createdAt") VALUES ($1::text, $2::text, $3::text, $4::text, $5::text, $6::text, $7::text, $8::jsonb, now())"#;
const LOCK_THREAD_SQL: &str = r#"SELECT "status"::text, "visibility"::text, "lastActivitySequence"::int8 FROM public."creator_work_team_comment_thread" WHERE "workId" = $1::text AND "id" = $2::text LIMIT 1 FOR UPDATE"#;
const UPDATE_THREAD_RESOLUTION_SQL: &str = r#"UPDATE public."creator_work_team_comment_thread" SET "status" = $2::text, "resolvedBy" = $3::text, "resolvedAt" = CASE WHEN $2::text = 'resolved' THEN now() ELSE NULL END, "lastActivitySequence" = $4::int8, "updatedAt" = now() WHERE "id" = $1::text"#;
const UPDATE_THREAD_ANCHOR_SQL: &str = r#"UPDATE public."creator_work_team_comment_thread" SET "anchor" = $3::jsonb, "lastActivitySequence" = $4::int8, "updatedAt" = now() WHERE "id" = $1::text AND "lastActivitySequence" = $2::int8"#;
const UPDATE_THREAD_VISIBILITY_SQL: &str = r#"UPDATE public."creator_work_team_comment_thread" SET "visibility" = $2::text, "lastActivitySequence" = $3::int8, "updatedAt" = now() WHERE "id" = $1::text"#;
const UPSERT_THREAD_READ_SQL: &str = r#"INSERT INTO public."creator_work_team_comment_read" ("threadId", "userId", "lastReadActivitySequence", "readAt") VALUES ($1::text, $2::text, $3::int8, now()) ON CONFLICT ("threadId", "userId") DO UPDATE SET "lastReadActivitySequence" = GREATEST(public."creator_work_team_comment_read"."lastReadActivitySequence", EXCLUDED."lastReadActivitySequence"), "readAt" = now() RETURNING "lastReadActivitySequence"::int8, to_char(("readAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;

#[derive(Debug, Clone)]
pub struct CreateThreadInput {
    pub work_id: String,
    pub mutation_id: String,
    pub request_hash: String,
    pub anchor: Value,
    pub visibility: String,
    pub target: Option<Value>,
    pub body: String,
    pub mentions: Value,
}

#[derive(Debug, Clone)]
pub struct ReplyThreadInput {
    pub work_id: String,
    pub thread_id: String,
    pub mutation_id: String,
    pub request_hash: String,
    pub body: String,
    pub mentions: Value,
}

#[derive(Debug, Clone)]
pub struct ReanchorThreadInput {
    pub work_id: String,
    pub thread_id: String,
    pub mutation_id: String,
    pub request_hash: String,
    pub expected_activity_sequence: i64,
    pub anchor: Value,
}

pub fn is_valid_visibility(raw: &str) -> bool {
    matches!(raw, "internal" | "external")
}

fn is_trimmed_id(v: Option<&Value>, max_chars: usize) -> bool {
    let Some(s) = v.and_then(Value::as_str) else { return false };
    let len = s.chars().count();
    (1..=max_chars).contains(&len) && s == s.trim() && !s.contains('\0')
}

fn is_unit_f64(v: Option<&Value>) -> Option<f64> {
    let n = v.and_then(Value::as_f64)?;
    (n.is_finite() && (0.0..=1.0).contains(&n)).then_some(n)
}

pub fn validate_team_comment_anchor(anchor: &Value) -> Result<(), PgRwError> {
    let Some(obj) = anchor.as_object() else { return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string())); };
    if !is_trimmed_id(obj.get("pageId"), MAX_ANCHOR_ID_CHARS) {
        return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
    }
    let ok = match obj.get("type").and_then(Value::as_str).unwrap_or("") {
        "page" => obj.len() == 2,
        "frame" => obj.len() == 3 && is_trimmed_id(obj.get("frameId"), MAX_ANCHOR_ID_CHARS),
        "element" => {
            let has_frame = obj.contains_key("frameId");
            obj.len() == (if has_frame { 4 } else { 3 })
                && is_trimmed_id(obj.get("elementId"), MAX_ANCHOR_ID_CHARS)
                && (!has_frame || is_trimmed_id(obj.get("frameId"), MAX_ANCHOR_ID_CHARS))
        }
        "point" => obj.len() == 4 && is_unit_f64(obj.get("x")).is_some() && is_unit_f64(obj.get("y")).is_some(),
        "region" => {
            if obj.len() != 6 {
                false
            } else if let (Some(x), Some(y), Some(w), Some(h)) = (
                is_unit_f64(obj.get("x")), is_unit_f64(obj.get("y")),
                is_unit_f64(obj.get("width")), is_unit_f64(obj.get("height")),
            ) {
                w >= 0.01 && h >= 0.01 && x + w <= 1.0 && y + h <= 1.0
            } else {
                false
            }
        }
        _ => false,
    };
    if ok { Ok(()) } else { Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string())) }
}

pub fn validate_team_comment_target(target: Option<&Value>) -> Result<(), PgRwError> {
    let Some(val) = target else { return Ok(()); };
    let Some(obj) = val.as_object() else { return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string())); };
    if obj.is_empty() { return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string())); }
    for (k, v) in obj {
        if !matches!(k.as_str(), "versionId" | "episodeId" | "cutId") || !is_trimmed_id(Some(v), MAX_ANCHOR_ID_CHARS) {
            return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
        }
    }
    Ok(())
}

pub fn validate_team_comment_mentions(mentions: &Value) -> Result<(), PgRwError> {
    let Some(arr) = mentions.as_array() else { return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string())); };
    if arr.len() > MAX_MENTIONS { return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string())); }
    for item in arr {
        let Some(obj) = item.as_object() else { return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string())); };
        if obj.len() != 2 || !is_trimmed_id(obj.get("name"), MAX_ID_UTF16_LEN) {
            return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
        }
        match obj.get("userId") {
            Some(Value::Null) => {}
            Some(v) if is_trimmed_id(Some(v), MAX_ID_UTF16_LEN) => {}
            _ => return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string())),
        }
    }
    Ok(())
}

async fn check_replay_receipt(
    tx: &deadpool_postgres::Transaction<'_>,
    work_id: &str,
    actor_id: &str,
    mutation_id: &str,
    op: &str,
    request_hash: &str,
) -> Result<Option<Value>, PgRwError> {
    let Some(row) = tx.query_opt(FIND_MUTATION_RECEIPT_SQL, &[&work_id, &actor_id, &mutation_id]).await.map_err(map_creator_pg_error)? else {
        return Ok(None);
    };
    let prev_op: String = row.try_get(0).map_err(decode_err)?;
    let prev_hash: String = row.try_get(1).map_err(decode_err)?;
    if prev_op != op || prev_hash != request_hash {
        return Err(conflict_with_code(ERR_CODE_IDEMPOTENCY_CONFLICT, IDEMPOTENCY_CONFLICT_MSG));
    }
    Ok(Some(row.try_get(2).map_err(decode_err)?))
}

fn decode_thread_row(row: &Row) -> Result<Value, PgRwError> {
    let last_seq: i64 = row.try_get(9).map_err(decode_err)?;
    let last_read: i64 = row.try_get(10).map_err(decode_err)?;
    Ok(json!({
        "id": row.try_get::<_, String>(0).map_err(decode_err)?,
        "workId": row.try_get::<_, String>(1).map_err(decode_err)?,
        "anchor": row.try_get::<_, Value>(2).map_err(decode_err)?,
        "status": row.try_get::<_, String>(3).map_err(decode_err)?,
        "visibility": row.try_get::<_, String>(4).map_err(decode_err)?,
        "target": row.try_get::<_, Option<Value>>(5).map_err(decode_err)?,
        "createdBy": row.try_get::<_, Option<String>>(6).map_err(decode_err)?,
        "resolvedBy": row.try_get::<_, Option<String>>(7).map_err(decode_err)?,
        "resolvedAt": row.try_get::<_, Option<String>>(8).map_err(decode_err)?,
        "lastActivitySequence": last_seq, "lastReadActivitySequence": last_read,
        "unread": last_seq > last_read,
        "messageCount": row.try_get::<_, i64>(11).map_err(decode_err)?,
        "createdAt": row.try_get::<_, String>(12).map_err(decode_err)?,
        "updatedAt": row.try_get::<_, String>(13).map_err(decode_err)?,
    }))
}

pub fn list_team_comment_threads(
    pool: &PgRwPool,
    actor_id: &str,
    work_id: &str,
    status_filter: Option<&str>,
    limit: Option<i64>,
) -> Result<Value, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    let wid = normalize_id(work_id, MAX_ID_UTF16_LEN, WORK_NOT_FOUND_MSG)?;
    let status_owned = match status_filter.map(str::trim).filter(|s| !s.is_empty()) {
        Some("open") => "open".to_string(),
        Some("resolved") => "resolved".to_string(),
        None => String::new(),
        Some(_) => return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string())),
    };
    let lim = clamp_limit(limit, 50, 200);
    let use_timeout = pool.parsed_dsn().uses_transaction_pooler;
    pool.with_client(|mut client| async move {
        let tx = begin_tx(&mut client, Some(READ_ISOLATION_LEVEL), true, use_timeout).await?;
        let outcome = async {
            let Some(access) = tx.query_opt(SELECT_WORK_ACCESS_RR_SQL, &[&wid, &actor]).await.map_err(map_creator_pg_error)? else {
                return Err(PgRwError::NotFound(WORK_NOT_FOUND_MSG.to_string()));
            };
            let owner: String = access.try_get(0).map_err(decode_err)?;
            let my_role: Option<String> = access.try_get(2).map_err(decode_err)?;
            let my_status: Option<String> = access.try_get(3).map_err(decode_err)?;
            let is_owner = owner == actor;
            if !is_owner && my_status.as_deref() != Some("active") {
                return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string()));
            }
            let can_internal = can_edit_internal(is_owner, my_role.as_deref(), my_status.as_deref());
            let rows = tx.query(LIST_COMMENT_THREADS_RR_SQL, &[&wid, &actor, &can_internal, &status_owned, &lim]).await.map_err(map_creator_pg_error)?;
            let mut items = Vec::with_capacity(rows.len());
            for row in &rows { items.push(decode_thread_row(row)?); }
            Ok(json!({ "items": items }))
        }
        .await;
        finish_tx(tx, outcome).await
    })
}

pub fn create_team_comment_thread(pool: &PgRwPool, actor_id: &str, input: CreateThreadInput) -> Result<Value, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    let wid = normalize_id(&input.work_id, MAX_ID_UTF16_LEN, WORK_NOT_FOUND_MSG)?;
    let mut_id = normalize_id(&input.mutation_id, MAX_MUTATION_ID_UTF16_LEN, INVALID_INPUT_MSG)?;
    let body = normalize_non_empty_text(&input.body, MAX_COMMENT_BODY_CHARS, INVALID_INPUT_MSG)?;
    if !is_sha256_hex(&input.request_hash) || !is_valid_visibility(&input.visibility) {
        return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
    }
    validate_team_comment_anchor(&input.anchor)?;
    validate_team_comment_target(input.target.as_ref())?;
    validate_team_comment_mentions(&input.mentions)?;
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let _ = require_active_user_for_share_tx(tx, &actor).await?;
            let Some(access) = tx.query_opt(LOCK_WORK_ACCESS_FOR_UPDATE_SQL, &[&wid, &actor]).await.map_err(map_creator_pg_error)? else {
                return Err(PgRwError::NotFound(WORK_NOT_FOUND_MSG.to_string()));
            };
            let owner: String = access.try_get(0).map_err(decode_err)?;
            let my_role: Option<String> = access.try_get(2).map_err(decode_err)?;
            let my_status: Option<String> = access.try_get(3).map_err(decode_err)?;
            if !can_comment(owner == actor, my_role.as_deref(), my_status.as_deref()) {
                return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string()));
            }
            if input.visibility == "internal" && !can_edit_internal(owner == actor, my_role.as_deref(), my_status.as_deref()) {
                return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string()));
            }
            if let Some(replayed) = check_replay_receipt(tx, &wid, &actor, &mut_id, "thread_create", &input.request_hash).await? {
                return Ok(replayed);
            }
            let (thread_id, message_id, activity_id) = (random_uuid_v4(), random_uuid_v4(), random_uuid_v4());
            tx.execute(INSERT_THREAD_SQL, &[&thread_id, &wid, &input.anchor, &input.visibility, &input.target, &actor]).await.map_err(map_creator_pg_error)?;
            let msg_row = tx.query_one(INSERT_MESSAGE_SQL, &[&message_id, &thread_id, &actor, &body, &input.mentions]).await.map_err(map_creator_pg_error)?;
            let act_row = tx.query_one(INSERT_ACTIVITY_SQL, &[&activity_id, &wid, &thread_id, &actor, &Some(message_id.clone()), &"thread_created"]).await.map_err(map_creator_pg_error)?;
            let seq: i64 = act_row.try_get(0).map_err(decode_err)?;
            tx.execute(BUMP_THREAD_SEQ_SQL, &[&thread_id, &seq]).await.map_err(map_creator_pg_error)?;
            let response = json!({
                "threadId": thread_id, "messageId": message_id, "workId": wid,
                "visibility": input.visibility, "activitySequence": seq,
                "createdAt": msg_row.try_get::<_, String>(0).map_err(decode_err)?,
            });
            tx.execute(INSERT_MUTATION_RECEIPT_SQL, &[&wid, &actor, &mut_id, &"thread_create", &input.request_hash, &thread_id, &Some(message_id), &response]).await.map_err(map_creator_pg_error)?;
            Ok(response)
        })
    })
}

pub fn reply_team_comment(pool: &PgRwPool, actor_id: &str, input: ReplyThreadInput) -> Result<Value, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    let wid = normalize_id(&input.work_id, MAX_ID_UTF16_LEN, WORK_NOT_FOUND_MSG)?;
    let tid = normalize_id(&input.thread_id, MAX_ID_UTF16_LEN, THREAD_NOT_FOUND_MSG)?;
    let mut_id = normalize_id(&input.mutation_id, MAX_MUTATION_ID_UTF16_LEN, INVALID_INPUT_MSG)?;
    let body = normalize_non_empty_text(&input.body, MAX_COMMENT_BODY_CHARS, INVALID_INPUT_MSG)?;
    if !is_sha256_hex(&input.request_hash) { return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string())); }
    validate_team_comment_mentions(&input.mentions)?;
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let _ = require_active_user_for_share_tx(tx, &actor).await?;
            let Some(access) = tx.query_opt(LOCK_WORK_ACCESS_FOR_UPDATE_SQL, &[&wid, &actor]).await.map_err(map_creator_pg_error)? else {
                return Err(PgRwError::NotFound(WORK_NOT_FOUND_MSG.to_string()));
            };
            let owner: String = access.try_get(0).map_err(decode_err)?;
            let my_role: Option<String> = access.try_get(2).map_err(decode_err)?;
            let my_status: Option<String> = access.try_get(3).map_err(decode_err)?;
            if !can_comment(owner == actor, my_role.as_deref(), my_status.as_deref()) {
                return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string()));
            }
            if let Some(replayed) = check_replay_receipt(tx, &wid, &actor, &mut_id, "reply_add", &input.request_hash).await? {
                return Ok(replayed);
            }
            let Some(thread) = tx.query_opt(LOCK_THREAD_SQL, &[&wid, &tid]).await.map_err(map_creator_pg_error)? else {
                return Err(PgRwError::NotFound(THREAD_NOT_FOUND_MSG.to_string()));
            };
            let vis: String = thread.try_get(1).map_err(decode_err)?;
            if vis == "internal" && !can_edit_internal(owner == actor, my_role.as_deref(), my_status.as_deref()) {
                return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string()));
            }
            let (message_id, activity_id) = (random_uuid_v4(), random_uuid_v4());
            let msg_row = tx.query_one(INSERT_MESSAGE_SQL, &[&message_id, &tid, &actor, &body, &input.mentions]).await.map_err(map_creator_pg_error)?;
            let act_row = tx.query_one(INSERT_ACTIVITY_SQL, &[&activity_id, &wid, &tid, &actor, &Some(message_id.clone()), &"reply_added"]).await.map_err(map_creator_pg_error)?;
            let seq: i64 = act_row.try_get(0).map_err(decode_err)?;
            tx.execute(BUMP_THREAD_SEQ_SQL, &[&tid, &seq]).await.map_err(map_creator_pg_error)?;
            let response = json!({ "threadId": tid, "messageId": message_id, "activitySequence": seq, "createdAt": msg_row.try_get::<_, String>(0).map_err(decode_err)? });
            tx.execute(INSERT_MUTATION_RECEIPT_SQL, &[&wid, &actor, &mut_id, &"reply_add", &input.request_hash, &tid, &Some(message_id), &response]).await.map_err(map_creator_pg_error)?;
            Ok(response)
        })
    })
}

pub fn reanchor_team_comment(pool: &PgRwPool, actor_id: &str, input: ReanchorThreadInput) -> Result<Value, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    let wid = normalize_id(&input.work_id, MAX_ID_UTF16_LEN, WORK_NOT_FOUND_MSG)?;
    let tid = normalize_id(&input.thread_id, MAX_ID_UTF16_LEN, THREAD_NOT_FOUND_MSG)?;
    let mut_id = normalize_id(&input.mutation_id, MAX_MUTATION_ID_UTF16_LEN, INVALID_INPUT_MSG)?;
    if !is_sha256_hex(&input.request_hash) || input.expected_activity_sequence < 0 {
        return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
    }
    validate_team_comment_anchor(&input.anchor)?;
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let _ = require_active_user_for_share_tx(tx, &actor).await?;
            let Some(access) = tx.query_opt(LOCK_WORK_ACCESS_FOR_UPDATE_SQL, &[&wid, &actor]).await.map_err(map_creator_pg_error)? else {
                return Err(PgRwError::NotFound(WORK_NOT_FOUND_MSG.to_string()));
            };
            let owner: String = access.try_get(0).map_err(decode_err)?;
            let my_role: Option<String> = access.try_get(2).map_err(decode_err)?;
            let my_status: Option<String> = access.try_get(3).map_err(decode_err)?;
            if !can_edit_internal(owner == actor, my_role.as_deref(), my_status.as_deref()) {
                return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string()));
            }
            if let Some(replayed) = check_replay_receipt(tx, &wid, &actor, &mut_id, "thread_reanchor", &input.request_hash).await? {
                return Ok(replayed);
            }
            let Some(thread) = tx.query_opt(LOCK_THREAD_SQL, &[&wid, &tid]).await.map_err(map_creator_pg_error)? else {
                return Err(PgRwError::NotFound(THREAD_NOT_FOUND_MSG.to_string()));
            };
            let current_seq: i64 = thread.try_get(2).map_err(decode_err)?;
            if current_seq != input.expected_activity_sequence {
                return Err(conflict_with_code(ERR_CODE_CONCURRENT_MODIFICATION, STALE_SEQUENCE_MSG));
            }
            let activity_id = random_uuid_v4();
            let act_row = tx.query_one(INSERT_ACTIVITY_SQL, &[&activity_id, &wid, &tid, &actor, &Option::<String>::None, &"reanchored"]).await.map_err(map_creator_pg_error)?;
            let seq: i64 = act_row.try_get(0).map_err(decode_err)?;
            if tx.execute(UPDATE_THREAD_ANCHOR_SQL, &[&tid, &current_seq, &input.anchor, &seq]).await.map_err(map_creator_pg_error)? != 1 {
                return Err(conflict_with_code(ERR_CODE_CONCURRENT_MODIFICATION, STALE_SEQUENCE_MSG));
            }
            let response = json!({ "threadId": tid, "anchor": input.anchor, "activitySequence": seq });
            tx.execute(INSERT_MUTATION_RECEIPT_SQL, &[&wid, &actor, &mut_id, &"thread_reanchor", &input.request_hash, &tid, &Option::<String>::None, &response]).await.map_err(map_creator_pg_error)?;
            Ok(response)
        })
    })
}

pub fn set_team_comment_resolution(pool: &PgRwPool, actor_id: &str, work_id: &str, thread_id: &str, resolved: bool) -> Result<Value, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    let wid = normalize_id(work_id, MAX_ID_UTF16_LEN, WORK_NOT_FOUND_MSG)?;
    let tid = normalize_id(thread_id, MAX_ID_UTF16_LEN, THREAD_NOT_FOUND_MSG)?;
    let (next_status, action) = if resolved { ("resolved", "resolved") } else { ("open", "reopened") };
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let _ = require_active_user_for_share_tx(tx, &actor).await?;
            let Some(access) = tx.query_opt(LOCK_WORK_ACCESS_FOR_UPDATE_SQL, &[&wid, &actor]).await.map_err(map_creator_pg_error)? else {
                return Err(PgRwError::NotFound(WORK_NOT_FOUND_MSG.to_string()));
            };
            let owner: String = access.try_get(0).map_err(decode_err)?;
            let my_role: Option<String> = access.try_get(2).map_err(decode_err)?;
            let my_status: Option<String> = access.try_get(3).map_err(decode_err)?;
            if !can_edit_internal(owner == actor, my_role.as_deref(), my_status.as_deref()) {
                return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string()));
            }
            if tx.query_opt(LOCK_THREAD_SQL, &[&wid, &tid]).await.map_err(map_creator_pg_error)?.is_none() {
                return Err(PgRwError::NotFound(THREAD_NOT_FOUND_MSG.to_string()));
            }
            let act_id = random_uuid_v4();
            let act_row = tx.query_one(INSERT_ACTIVITY_SQL, &[&act_id, &wid, &tid, &actor, &Option::<String>::None, &action]).await.map_err(map_creator_pg_error)?;
            let seq: i64 = act_row.try_get(0).map_err(decode_err)?;
            let resolved_by: Option<&str> = if resolved { Some(actor.as_str()) } else { None };
            tx.execute(UPDATE_THREAD_RESOLUTION_SQL, &[&tid, &next_status, &resolved_by, &seq]).await.map_err(map_creator_pg_error)?;
            Ok(json!({ "threadId": tid, "status": next_status, "activitySequence": seq }))
        })
    })
}

pub fn set_team_comment_visibility(
    pool: &PgRwPool,
    actor_id: &str,
    work_id: &str,
    thread_id: &str,
    mutation_id: &str,
    request_hash: &str,
    visibility: &str,
) -> Result<Value, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    let wid = normalize_id(work_id, MAX_ID_UTF16_LEN, WORK_NOT_FOUND_MSG)?;
    let tid = normalize_id(thread_id, MAX_ID_UTF16_LEN, THREAD_NOT_FOUND_MSG)?;
    let mut_id = normalize_id(mutation_id, MAX_MUTATION_ID_UTF16_LEN, INVALID_INPUT_MSG)?;
    if !is_sha256_hex(request_hash) || !is_valid_visibility(visibility) {
        return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
    }
    let (req_hash, vis_owned) = (request_hash.to_string(), visibility.to_string());
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let _ = require_active_user_for_share_tx(tx, &actor).await?;
            let Some(access) = tx.query_opt(LOCK_WORK_ACCESS_FOR_UPDATE_SQL, &[&wid, &actor]).await.map_err(map_creator_pg_error)? else {
                return Err(PgRwError::NotFound(WORK_NOT_FOUND_MSG.to_string()));
            };
            let owner: String = access.try_get(0).map_err(decode_err)?;
            let my_role: Option<String> = access.try_get(2).map_err(decode_err)?;
            let my_status: Option<String> = access.try_get(3).map_err(decode_err)?;
            if !can_edit_internal(owner == actor, my_role.as_deref(), my_status.as_deref()) {
                return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string()));
            }
            if let Some(replayed) = check_replay_receipt(tx, &wid, &actor, &mut_id, "thread_visibility", &req_hash).await? {
                return Ok(replayed);
            }
            if tx.query_opt(LOCK_THREAD_SQL, &[&wid, &tid]).await.map_err(map_creator_pg_error)?.is_none() {
                return Err(PgRwError::NotFound(THREAD_NOT_FOUND_MSG.to_string()));
            }
            let act_id = random_uuid_v4();
            let act_row = tx.query_one(INSERT_ACTIVITY_SQL, &[&act_id, &wid, &tid, &actor, &Option::<String>::None, &"visibility_changed"]).await.map_err(map_creator_pg_error)?;
            let seq: i64 = act_row.try_get(0).map_err(decode_err)?;
            tx.execute(UPDATE_THREAD_VISIBILITY_SQL, &[&tid, &vis_owned, &seq]).await.map_err(map_creator_pg_error)?;
            let response = json!({ "threadId": tid, "visibility": vis_owned, "activitySequence": seq });
            tx.execute(INSERT_MUTATION_RECEIPT_SQL, &[&wid, &actor, &mut_id, &"thread_visibility", &req_hash, &tid, &Option::<String>::None, &response]).await.map_err(map_creator_pg_error)?;
            Ok(response)
        })
    })
}

pub fn mark_team_comment_read(pool: &PgRwPool, actor_id: &str, work_id: &str, thread_id: &str, last_read_sequence: i64) -> Result<Value, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    let wid = normalize_id(work_id, MAX_ID_UTF16_LEN, WORK_NOT_FOUND_MSG)?;
    let tid = normalize_id(thread_id, MAX_ID_UTF16_LEN, THREAD_NOT_FOUND_MSG)?;
    if last_read_sequence < 0 { return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string())); }
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let _ = require_active_user_for_share_tx(tx, &actor).await?;
            let Some(access) = tx.query_opt(SELECT_WORK_ACCESS_RR_SQL, &[&wid, &actor]).await.map_err(map_creator_pg_error)? else {
                return Err(PgRwError::NotFound(WORK_NOT_FOUND_MSG.to_string()));
            };
            let owner: String = access.try_get(0).map_err(decode_err)?;
            let my_role: Option<String> = access.try_get(2).map_err(decode_err)?;
            let my_status: Option<String> = access.try_get(3).map_err(decode_err)?;
            if owner != actor && my_status.as_deref() != Some("active") {
                return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string()));
            }
            let Some(thread) = tx.query_opt(LOCK_THREAD_SQL, &[&wid, &tid]).await.map_err(map_creator_pg_error)? else {
                return Err(PgRwError::NotFound(THREAD_NOT_FOUND_MSG.to_string()));
            };
            let visibility: String = thread.try_get(1).map_err(decode_err)?;
            if visibility == "internal" && !can_edit_internal(owner == actor, my_role.as_deref(), my_status.as_deref()) {
                return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string()));
            }
            let row = tx.query_one(UPSERT_THREAD_READ_SQL, &[&tid, &actor, &last_read_sequence]).await.map_err(map_creator_pg_error)?;
            Ok(json!({ "threadId": tid, "lastReadActivitySequence": row.try_get::<_, i64>(0).map_err(decode_err)?, "readAt": row.try_get::<_, String>(1).map_err(decode_err)? }))
        })
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::pg_rw::creator::{
        assert_lock_free_read_sql, assert_no_bare_for_update_on_join, assert_no_runtime_ddl,
        assert_no_secret_or_object_path_projection, assert_sequential_placeholders,
        assert_tz_utc_to_char,
    };

    const ALL_SQL: [(&str, usize); 12] = [
        (LIST_COMMENT_THREADS_RR_SQL, 5), (FIND_MUTATION_RECEIPT_SQL, 3),
        (INSERT_THREAD_SQL, 6), (INSERT_MESSAGE_SQL, 5), (INSERT_ACTIVITY_SQL, 6),
        (BUMP_THREAD_SEQ_SQL, 2), (INSERT_MUTATION_RECEIPT_SQL, 8), (LOCK_THREAD_SQL, 2),
        (UPDATE_THREAD_RESOLUTION_SQL, 4), (UPDATE_THREAD_ANCHOR_SQL, 4),
        (UPDATE_THREAD_VISIBILITY_SQL, 3), (UPSERT_THREAD_READ_SQL, 3),
    ];

    #[test]
    fn validates_sql_and_comment_contracts() {
        for (sql, count) in ALL_SQL {
            assert_no_runtime_ddl(sql);
            assert_no_bare_for_update_on_join(sql);
            assert_no_secret_or_object_path_projection(sql);
            assert_sequential_placeholders(sql, count);
        }
        assert_lock_free_read_sql(LIST_COMMENT_THREADS_RR_SQL);
        assert_tz_utc_to_char(LIST_COMMENT_THREADS_RR_SQL, r#"t."resolvedAt""#);
        assert!(validate_team_comment_anchor(&json!({ "type": "page", "pageId": "p1" })).is_ok());
        assert!(validate_team_comment_anchor(&json!({ "type": "region", "pageId": "p1", "x": 0.2, "y": 0.2, "width": 0.5, "height": 0.5 })).is_ok());
        assert!(validate_team_comment_anchor(&json!({ "type": "region", "pageId": "p1", "x": 0.8, "y": 0.2, "width": 0.5, "height": 0.5 })).is_err());
        assert!(validate_team_comment_anchor(&json!({ "type": "region", "pageId": "p1", "x": 0.1, "y": 0.1, "width": 0.005, "height": 0.1 })).is_err());
        assert!(validate_team_comment_target(Some(&json!({ "cutId": "cut-1" }))).is_ok());
        assert!(validate_team_comment_target(Some(&json!({}))).is_err());
        assert!(validate_team_comment_mentions(&json!([{ "userId": Value::Null, "name": "편집자" }])).is_ok());
        assert!(validate_team_comment_mentions(&json!([{ "userId": "u1" }])).is_err());
        let too_many: Vec<Value> = (0..21).map(|i| json!({ "userId": Value::Null, "name": format!("u{i}") })).collect();
        assert!(validate_team_comment_mentions(&Value::Array(too_many)).is_err());
    }
}
