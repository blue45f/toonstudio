//! `public.creator_promotion_*` PostgreSQL 17 직접 읽기/쓰기 쿼리 (NestJS `promotion` 패리티, 자동 DDL 금지).

mod comments;
mod sql;

use std::collections::HashMap;
use std::sync::{Mutex, OnceLock};

use serde_json::{json, Value};
use tokio_postgres::Row;

use crate::crypto::{format_iso8601_utc, parse_iso8601_ms, random_uuid_v4, unix_timestamp_ms};
use crate::pg_rw::{PgRwClient, PgRwError, PgRwPool};
use crate::pg_tls::redact_pg_error_text;

pub use comments::{
    add_comment, delete_comment, exceed_reply_depth_limit, parse_comment_parent_id,
    toggle_comment_like, update_comment, MAX_COMMENT_UTF16_LEN, MAX_THREADED_COMMENT_REPLY_DEPTH,
};

pub const PROMOTION_PAGE_SIZE: usize = 20;
pub const PROMOTION_MAX_DAILY_POSTS: i32 = 5;
pub const PROMOTION_MAX_TOTAL_POSTS: i32 = 100;
pub const PROMOTION_ACTION_RATE_LIMIT: usize = 30;
pub const PROMOTION_ACTION_WINDOW_MS: u64 = 600_000;
pub const PROMOTION_RATE_LIMIT_MAX_BUCKETS: usize = 10_000;
pub const POST_AUTHOR_FALLBACK: &str = "작가";
pub const COMMENT_AUTHOR_FALLBACK: &str = "독자";

const RATE_LIMIT_MESSAGE: &str = "요청이 너무 잦아요. 잠시 후 다시 시도해 주세요.";
const PUBLISH_QUOTA_MESSAGE: &str =
    "홍보는 하루 5개, 계정당 총 100개까지 등록할 수 있어요. 기존 글을 수정해 주세요.";
const POST_NOT_FOUND_MESSAGE: &str = "게시물을 찾을 수 없어요.";
const EDIT_CONFLICT_MESSAGE: &str =
    "다른 곳에서 변경됐거나 수정 권한이 없어요. 최신 글을 다시 열어 주세요.";
const ARCHIVE_CONFLICT_MESSAGE: &str =
    "최신 글을 다시 열어 주세요. 작성자만 보관 상태를 바꿀 수 있어요.";
const REPORTS_FORBIDDEN_MESSAGE: &str = "운영자만 신고를 볼 수 있어요.";
const MODERATE_FORBIDDEN_MESSAGE: &str = "운영자만 공개 상태를 변경할 수 있어요.";
const LOGIN_REQUIRED_MESSAGE: &str = "로그인이 필요해요.";
const LIST_LOGIN_REQUIRED_MESSAGE: &str = "로그인 후 내 게시물과 저장 목록을 볼 수 있어요.";

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PostCursor {
    pub created_at_iso: String,
    pub id: String,
}

#[derive(Debug, Clone, Default)]
pub struct PostListQuery {
    pub mine: bool,
    pub saved: bool,
    pub kind: Option<String>,
    pub stage: Option<String>,
    pub genre: Option<String>,
    pub search: Option<String>,
    pub cursor: Option<PostCursor>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum PgErrorContext {
    General,
    CreatePost,
    AddComment,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) struct PostAccess {
    pub hidden: bool,
    pub archived: bool,
    pub can_moderate: bool,
}

/// 10분 창 기준 액션·사용자별 30회 한도, 버킷 10,000개 상한 fail-closed 제한기.
#[derive(Default)]
pub struct PromotionRateLimiter(Mutex<HashMap<String, Vec<u64>>>);

impl PromotionRateLimiter {
    pub fn check_at(&self, action: &str, user_id: &str, now_ms: u64) -> Result<(), PgRwError> {
        let mut buckets = self
            .0
            .lock()
            .map_err(|_| PgRwError::RateLimited(RATE_LIMIT_MESSAGE.into()))?;
        let key = format!("{action}:{user_id}");
        if let Some(times) = buckets.get_mut(&key) {
            times.retain(|&t| now_ms.saturating_sub(t) < PROMOTION_ACTION_WINDOW_MS);
            if times.len() >= PROMOTION_ACTION_RATE_LIMIT {
                return Err(PgRwError::RateLimited(RATE_LIMIT_MESSAGE.into()));
            }
            times.push(now_ms);
            return Ok(());
        }
        if buckets.len() >= PROMOTION_RATE_LIMIT_MAX_BUCKETS {
            buckets.retain(|_, ts| {
                ts.iter()
                    .any(|&t| now_ms.saturating_sub(t) < PROMOTION_ACTION_WINDOW_MS)
            });
            if buckets.len() >= PROMOTION_RATE_LIMIT_MAX_BUCKETS {
                return Err(PgRwError::RateLimited(RATE_LIMIT_MESSAGE.into()));
            }
        }
        buckets.insert(key, vec![now_ms]);
        Ok(())
    }
}

pub fn enforce_action_quota(action: &str, user_id: &str) -> Result<(), PgRwError> {
    static LIMITER: OnceLock<PromotionRateLimiter> = OnceLock::new();
    LIMITER
        .get_or_init(PromotionRateLimiter::default)
        .check_at(action, user_id, unix_timestamp_ms())
}

pub fn escape_like_pattern(value: &str) -> String {
    let mut out = String::with_capacity(value.len());
    for ch in value.chars() {
        if matches!(ch, '\\' | '%' | '_') {
            out.push('\\');
        }
        out.push(ch);
    }
    out
}

pub fn parse_cursor(raw: &str) -> Option<PostCursor> {
    if raw.len() > 90 {
        return None;
    }
    let (stamp, id) = raw.split_once('|')?;
    let ms = u64::try_from(parse_iso8601_ms(stamp)?).ok()?;
    if format_iso8601_utc(ms) != stamp {
        return None;
    }
    let bytes = id.as_bytes();
    if bytes.len() != 36 {
        return None;
    }
    for (idx, &b) in bytes.iter().enumerate() {
        if matches!(idx, 8 | 13 | 18 | 23) {
            if b != b'-' {
                return None;
            }
        } else if !b.is_ascii_hexdigit() {
            return None;
        }
    }
    if !matches!(bytes[14], b'1'..=b'5') || !b"89abAB".contains(&bytes[19]) {
        return None;
    }
    Some(PostCursor {
        created_at_iso: stamp.to_string(),
        id: id.to_string(),
    })
}

pub fn format_next_cursor(created_at_iso: &str, id: &str) -> String {
    format!("{created_at_iso}|{id}")
}

pub fn check_publish_quota(total: i32, daily: i32) -> Result<(), PgRwError> {
    if total >= PROMOTION_MAX_TOTAL_POSTS || daily >= PROMOTION_MAX_DAILY_POSTS {
        return Err(PgRwError::RateLimited(PUBLISH_QUOTA_MESSAGE.into()));
    }
    Ok(())
}

pub fn checked_next_post_version(version: u64) -> Option<(i32, i32)> {
    let cur = i32::try_from(version).ok().filter(|&v| v >= 1)?;
    Some((cur, cur.checked_add(1)?))
}

pub(crate) fn author_json(user_id: &str, name: Option<&str>, fallback: &str) -> Value {
    json!({ "id": user_id, "name": name.unwrap_or(fallback) })
}

pub(crate) fn decode_err(err: tokio_postgres::Error) -> PgRwError {
    PgRwError::Unavailable(redact_pg_error_text(&format!("row decode error: {err}"), ""))
}

pub(crate) fn map_pg_sqlstate(
    code: &str,
    constraint: Option<&str>,
    ctx: PgErrorContext,
    redacted_msg: String,
) -> PgRwError {
    match code {
        "23503" => match ctx {
            PgErrorContext::CreatePost => PgRwError::Unauthorized(LOGIN_REQUIRED_MESSAGE.into()),
            PgErrorContext::AddComment => {
                if constraint == Some("creator_promotion_comment_parent_fkey") {
                    PgRwError::BadRequest("답글을 남길 댓글을 찾을 수 없어요.".into())
                } else if constraint.is_some_and(|c| c.contains("postId")) {
                    PgRwError::NotFound(POST_NOT_FOUND_MESSAGE.into())
                } else if constraint.is_some_and(|c| c.contains("userId")) {
                    PgRwError::Unauthorized(LOGIN_REQUIRED_MESSAGE.into())
                } else {
                    PgRwError::BadRequest("댓글을 작성할 수 없어요.".into())
                }
            }
            PgErrorContext::General => {
                if constraint.is_some_and(|c| c.contains("postId")) {
                    PgRwError::NotFound(POST_NOT_FOUND_MESSAGE.into())
                } else {
                    PgRwError::Unauthorized(LOGIN_REQUIRED_MESSAGE.into())
                }
            }
        },
        "22P02" | "22P05" | "22021" | "22007" | "22008" | "23514" => {
            PgRwError::BadRequest("요청 내용을 확인해 주세요.".into())
        }
        _ => PgRwError::Unavailable(redacted_msg),
    }
}

pub(crate) fn map_pg_error(err: tokio_postgres::Error, ctx: PgErrorContext) -> PgRwError {
    let redacted = redact_pg_error_text(&err.to_string(), "");
    if let Some(db_err) = err.as_db_error() {
        return map_pg_sqlstate(db_err.code().code(), db_err.constraint(), ctx, redacted);
    }
    PgRwError::Unavailable(redacted)
}

pub(crate) fn conflict(message: &str) -> PgRwError {
    PgRwError::Conflict {
        code: None,
        message: message.into(),
        details: None,
    }
}

fn require_user_id(user_id: &str) -> Result<String, PgRwError> {
    if user_id.is_empty() {
        return Err(PgRwError::Unauthorized(LOGIN_REQUIRED_MESSAGE.into()));
    }
    Ok(user_id.to_string())
}

fn extract_post_columns(payload: &Value) -> Result<(String, String, String, String), PgRwError> {
    let obj = payload
        .as_object()
        .ok_or_else(|| PgRwError::BadRequest("게시물 내용을 확인해 주세요.".into()))?;
    let field = |key: &str| {
        obj.get(key)
            .and_then(Value::as_str)
            .map(str::to_string)
            .ok_or_else(|| PgRwError::BadRequest("게시물 내용을 확인해 주세요.".into()))
    };
    Ok((field("title")?, field("kind")?, field("stage")?, field("genre")?))
}

fn post_from_row(row: &Row) -> Result<(String, Value), PgRwError> {
    let id: String = row.try_get(0).map_err(decode_err)?;
    let user_id: String = row.try_get(1).map_err(decode_err)?;
    let author_name: Option<String> = row.try_get(2).map_err(decode_err)?;
    let payload: Value = row.try_get(3).map_err(decode_err)?;
    let version: i32 = row.try_get(4).map_err(decode_err)?;
    let hidden: bool = row.try_get(5).map_err(decode_err)?;
    let archived: bool = row.try_get(6).map_err(decode_err)?;
    let saved: bool = row.try_get(7).map_err(decode_err)?;
    let created_at: String = row.try_get(8).map_err(decode_err)?;
    let updated_at: String = row.try_get(9).map_err(decode_err)?;
    let Value::Object(mut obj) = payload else {
        return Err(PgRwError::Unavailable("invalid promotion payload json".into()));
    };
    obj.insert("id".into(), Value::String(id));
    obj.insert("author".into(), author_json(&user_id, author_name.as_deref(), POST_AUTHOR_FALLBACK));
    obj.insert("createdAt".into(), Value::String(created_at));
    obj.insert("updatedAt".into(), Value::String(updated_at));
    obj.insert("version".into(), json!(version));
    obj.insert("hidden".into(), Value::Bool(hidden));
    obj.insert("archived".into(), Value::Bool(archived));
    obj.insert("saved".into(), Value::Bool(saved));
    Ok((user_id, Value::Object(obj)))
}

async fn is_staff_client(client: &PgRwClient<'_>, user_id: &str) -> Result<bool, PgRwError> {
    Ok(client
        .query_opt(sql::CHECK_STAFF_SQL, &[&user_id])
        .await
        .map_err(|e| map_pg_error(e, PgErrorContext::General))?
        .is_some())
}

async fn is_staff_tx(tx: &deadpool_postgres::Transaction<'_>, user_id: &str) -> Result<bool, PgRwError> {
    Ok(tx
        .query_opt(sql::CHECK_STAFF_SQL, &[&user_id])
        .await
        .map_err(|e| map_pg_error(e, PgErrorContext::General))?
        .is_some())
}

pub(crate) async fn ensure_post_accessible_tx(
    tx: &deadpool_postgres::Transaction<'_>,
    post_id: &str,
    viewer_id: &str,
) -> Result<PostAccess, PgRwError> {
    let row = tx
        .query_opt(sql::SELECT_POST_ACCESS_SQL, &[&post_id])
        .await
        .map_err(|e| map_pg_error(e, PgErrorContext::General))?
        .ok_or_else(|| PgRwError::NotFound(POST_NOT_FOUND_MESSAGE.into()))?;
    let owner_id: String = row.try_get(0).map_err(decode_err)?;
    let hidden: bool = row.try_get(1).map_err(decode_err)?;
    let archived: bool = row.try_get(2).map_err(decode_err)?;
    let can_manage = owner_id == viewer_id;
    let can_moderate = is_staff_tx(tx, viewer_id).await?;
    if (hidden || archived) && !can_manage && !can_moderate {
        return Err(PgRwError::NotFound(POST_NOT_FOUND_MESSAGE.into()));
    }
    Ok(PostAccess { hidden, archived, can_moderate })
}

pub fn list_posts(
    pool: &PgRwPool,
    viewer_id: Option<&str>,
    query: PostListQuery,
) -> Result<Value, PgRwError> {
    let viewer = viewer_id.filter(|s| !s.is_empty()).map(str::to_string);
    if (query.mine || query.saved) && viewer.is_none() {
        return Err(PgRwError::Unauthorized(LIST_LOGIN_REQUIRED_MESSAGE.into()));
    }
    let search_pattern = query
        .search
        .as_deref()
        .filter(|s| !s.is_empty())
        .map(|s| format!("%{}%", escape_like_pattern(s)));
    let (cursor_iso, cursor_id) = match query.cursor {
        Some(c) => (Some(c.created_at_iso), Some(c.id)),
        None => (None, None),
    };
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let (vp, kp, sp, gp) = (
                viewer.as_deref(),
                query.kind.as_deref(),
                query.stage.as_deref(),
                query.genre.as_deref(),
            );
            let (qp, c_iso, c_id) = (
                search_pattern.as_deref(),
                cursor_iso.as_deref(),
                cursor_id.as_deref(),
            );
            let rows = client
                .query(
                    sql::LIST_POSTS_SQL,
                    &[&vp, &query.mine, &query.saved, &kp, &sp, &gp, &qp, &c_iso, &c_id],
                )
                .await
                .map_err(|e| map_pg_error(e, PgErrorContext::General))?;
            let has_more = rows.len() > PROMOTION_PAGE_SIZE;
            let mut items = Vec::with_capacity(rows.len().min(PROMOTION_PAGE_SIZE));
            for row in rows.iter().take(PROMOTION_PAGE_SIZE) {
                items.push(post_from_row(row)?.1);
            }
            let next_cursor = if has_more {
                items.last().and_then(|last| {
                    Some(format_next_cursor(
                        last.get("createdAt").and_then(Value::as_str)?,
                        last.get("id").and_then(Value::as_str)?,
                    ))
                })
            } else {
                None
            };
            let can_moderate = match vp {
                Some(vid) => is_staff_client(&client, vid).await?,
                None => false,
            };
            Ok(json!({
                "items": items,
                "hasMore": has_more,
                "nextCursor": next_cursor,
                "canModerate": can_moderate,
            }))
        })
    })
}

pub fn get_post_detail(
    pool: &PgRwPool,
    post_id: &str,
    viewer_id: Option<&str>,
) -> Result<Value, PgRwError> {
    let pid = post_id.to_string();
    let viewer = viewer_id.filter(|s| !s.is_empty()).map(str::to_string);
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let vp = viewer.as_deref();
            let row = client
                .query_opt(sql::SELECT_POST_BY_ID_SQL, &[&vp, &pid])
                .await
                .map_err(|e| map_pg_error(e, PgErrorContext::General))?
                .ok_or_else(|| PgRwError::NotFound(POST_NOT_FOUND_MESSAGE.into()))?;
            let (owner_id, post_json) = post_from_row(&row)?;
            let hidden = post_json.get("hidden").and_then(Value::as_bool).unwrap_or(false);
            let archived = post_json.get("archived").and_then(Value::as_bool).unwrap_or(false);
            let can_manage = vp.is_some_and(|vid| vid == owner_id);
            let can_moderate = match vp {
                Some(vid) => is_staff_client(&client, vid).await?,
                None => false,
            };
            if (hidden || archived) && !can_manage && !can_moderate {
                return Err(PgRwError::NotFound(POST_NOT_FOUND_MESSAGE.into()));
            }
            let thread = comments::list_comments_client(&client, &pid, vp).await?;
            Ok(json!({
                "post": post_json,
                "canManage": can_manage,
                "canModerate": can_moderate,
                "comments": thread,
            }))
        })
    })
}

pub fn list_reports(pool: &PgRwPool, actor_id: &str) -> Result<Value, PgRwError> {
    let actor = require_user_id(actor_id)?;
    pool.with_query_client(move |client| {
        Box::pin(async move {
            if !is_staff_client(&client, &actor).await? {
                return Err(PgRwError::Forbidden(REPORTS_FORBIDDEN_MESSAGE.into()));
            }
            let rows = client
                .query(sql::LIST_REPORTS_SQL, &[])
                .await
                .map_err(|e| map_pg_error(e, PgErrorContext::General))?;
            let mut items = Vec::with_capacity(rows.len());
            for row in rows {
                let post_id: String = row.try_get(0).map_err(decode_err)?;
                let title: String = row.try_get(1).map_err(decode_err)?;
                let reason: String = row.try_get(2).map_err(decode_err)?;
                let created_at: String = row.try_get(3).map_err(decode_err)?;
                let hidden: bool = row.try_get(4).map_err(decode_err)?;
                items.push(json!({
                    "postId": post_id,
                    "title": title,
                    "reason": reason,
                    "createdAt": created_at,
                    "hidden": hidden,
                }));
            }
            Ok(Value::Array(items))
        })
    })
}

pub fn create_post(pool: &PgRwPool, user_id: &str, payload: Value) -> Result<Value, PgRwError> {
    let uid = require_user_id(user_id)?;
    let (title, kind, stage, genre) = extract_post_columns(&payload)?;
    let id = random_uuid_v4();
    let now_ms = unix_timestamp_ms();
    let now_iso = format_iso8601_utc(now_ms);
    let day_ago_iso = format_iso8601_utc(now_ms.saturating_sub(86_400_000));
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            tx.execute(sql::ADVISORY_LOCK_USER_SQL, &[&uid])
                .await
                .map_err(|e| map_pg_error(e, PgErrorContext::CreatePost))?;
            let count_row = tx
                .query_one(sql::COUNT_USER_POSTS_SQL, &[&uid, &day_ago_iso])
                .await
                .map_err(|e| map_pg_error(e, PgErrorContext::CreatePost))?;
            let total: i32 = count_row.try_get(0).map_err(decode_err)?;
            let daily: i32 = count_row.try_get(1).map_err(decode_err)?;
            check_publish_quota(total, daily)?;
            tx.execute(
                sql::INSERT_POST_SQL,
                &[&id, &uid, &title, &kind, &stage, &genre, &payload, &now_iso],
            )
            .await
            .map_err(|e| map_pg_error(e, PgErrorContext::CreatePost))?;
            Ok(json!({ "id": id }))
        })
    })
}

pub fn update_post(
    pool: &PgRwPool,
    post_id: &str,
    user_id: &str,
    expected_version: u64,
    payload: Value,
) -> Result<Value, PgRwError> {
    let uid = require_user_id(user_id)?;
    let (title, kind, stage, genre) = extract_post_columns(&payload)?;
    let Some((cur_ver, next_ver)) = checked_next_post_version(expected_version) else {
        return Err(conflict(EDIT_CONFLICT_MESSAGE));
    };
    let pid = post_id.to_string();
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let row = tx
                .query_opt(
                    sql::UPDATE_POST_SQL,
                    &[&pid, &uid, &cur_ver, &payload, &title, &kind, &stage, &genre, &next_ver],
                )
                .await
                .map_err(|e| map_pg_error(e, PgErrorContext::General))?;
            if row.is_none() {
                return Err(conflict(EDIT_CONFLICT_MESSAGE));
            }
            Ok(json!({ "id": pid, "version": next_ver }))
        })
    })
}

pub fn archive_post(
    pool: &PgRwPool,
    post_id: &str,
    user_id: &str,
    expected_version: u64,
    archived: bool,
) -> Result<Value, PgRwError> {
    let uid = require_user_id(user_id)?;
    let Some((cur_ver, next_ver)) = checked_next_post_version(expected_version) else {
        return Err(conflict(ARCHIVE_CONFLICT_MESSAGE));
    };
    let pid = post_id.to_string();
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let row = tx
                .query_opt(sql::ARCHIVE_POST_SQL, &[&pid, &uid, &cur_ver, &archived, &next_ver])
                .await
                .map_err(|e| map_pg_error(e, PgErrorContext::General))?;
            if row.is_none() {
                return Err(conflict(ARCHIVE_CONFLICT_MESSAGE));
            }
            Ok(json!({ "id": pid, "version": next_ver }))
        })
    })
}

pub fn moderate_visibility(
    pool: &PgRwPool,
    post_id: &str,
    actor_id: &str,
    hidden: Option<bool>,
) -> Result<Value, PgRwError> {
    let actor = require_user_id(actor_id)?;
    let pid = post_id.to_string();
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            if !is_staff_tx(tx, &actor).await? {
                return Err(PgRwError::Forbidden(MODERATE_FORBIDDEN_MESSAGE.into()));
            }
            let Some(hidden) = hidden else {
                return Err(PgRwError::BadRequest("공개 상태를 확인해 주세요.".into()));
            };
            let row = tx
                .query_opt(sql::MODERATE_VISIBILITY_SQL, &[&pid, &hidden])
                .await
                .map_err(|e| map_pg_error(e, PgErrorContext::General))?;
            if row.is_none() {
                return Err(PgRwError::NotFound(POST_NOT_FOUND_MESSAGE.into()));
            }
            Ok(json!({ "hidden": hidden }))
        })
    })
}

pub fn set_bookmark(pool: &PgRwPool, post_id: &str, user_id: &str, saved: bool) -> Result<Value, PgRwError> {
    let uid = require_user_id(user_id)?;
    let pid = post_id.to_string();
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            ensure_post_accessible_tx(tx, &pid, &uid).await?;
            let stmt = if saved { sql::INSERT_BOOKMARK_SQL } else { sql::DELETE_BOOKMARK_SQL };
            tx.execute(stmt, &[&pid, &uid])
                .await
                .map_err(|e| map_pg_error(e, PgErrorContext::General))?;
            Ok(json!({ "saved": saved }))
        })
    })
}

pub fn report_post(pool: &PgRwPool, post_id: &str, user_id: &str, reason: String) -> Result<Value, PgRwError> {
    let uid = require_user_id(user_id)?;
    let pid = post_id.to_string();
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            ensure_post_accessible_tx(tx, &pid, &uid).await?;
            tx.execute(sql::INSERT_REPORT_SQL, &[&pid, &uid, &reason])
                .await
                .map_err(|e| map_pg_error(e, PgErrorContext::General))?;
            Ok(json!({ "reported": true }))
        })
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_cursor_like_escape_quota_version_and_author_fallbacks() {
        assert_eq!(escape_like_pattern(r"50%_a\b"), r"50\%\_a\\b");
        let valid = "2026-12-27T08:24:11.123Z|550e8400-e29b-41d4-a716-446655440000";
        let parsed = parse_cursor(valid).unwrap();
        assert_eq!(format_next_cursor(&parsed.created_at_iso, &parsed.id), valid);
        for bad in [
            "2026-12-27T08:24:11Z|550e8400-e29b-41d4-a716-446655440000",
            "2026-12-27T17:24:11.123+09:00|550e8400-e29b-41d4-a716-446655440000",
            "2026-12-27T08:24:11.123Z|550e8400-e29b-61d4-a716-446655440000",
            "2026-12-27T08:24:11.123Z|550e8400-e29b-41d4-1716-446655440000",
            "2026-12-27T08:24:11.123Z|550e8400-e29b-41d4-a716-446655440000|extra",
            "not-a-cursor",
        ] {
            assert!(parse_cursor(bad).is_none(), "expected reject: {bad}");
        }
        assert!(check_publish_quota(99, 4).is_ok());
        assert!(matches!(check_publish_quota(100, 0), Err(PgRwError::RateLimited(_))));
        assert!(matches!(check_publish_quota(0, 5), Err(PgRwError::RateLimited(_))));
        assert_eq!(checked_next_post_version(1), Some((1, 2)));
        assert_eq!(checked_next_post_version(0), None);
        assert_eq!(checked_next_post_version(i32::MAX as u64), None);
        assert_eq!(author_json("u1", None, POST_AUTHOR_FALLBACK)["name"], "작가");
        assert_eq!(author_json("u1", Some(""), POST_AUTHOR_FALLBACK)["name"], "");
        assert_eq!(author_json("u2", None, COMMENT_AUTHOR_FALLBACK)["name"], "독자");
    }

    #[test]
    fn rate_limiter_fails_closed_at_capacity_without_arbitrary_eviction() {
        let limiter = PromotionRateLimiter::default();
        let now = 10_000_000_u64;
        for _ in 0..PROMOTION_ACTION_RATE_LIMIT {
            assert!(limiter.check_at("publish", "u1", now).is_ok());
        }
        assert!(matches!(limiter.check_at("publish", "u1", now + 1), Err(PgRwError::RateLimited(_))));
        assert!(limiter.check_at("edit", "u1", now + 1).is_ok());
        assert!(limiter.check_at("publish", "u2", now + 1).is_ok());

        let cap = PromotionRateLimiter::default();
        for i in 0..PROMOTION_RATE_LIMIT_MAX_BUCKETS {
            assert!(cap.check_at("bookmark", &format!("u-{i}"), now).is_ok());
        }
        assert!(matches!(cap.check_at("bookmark", "overflow", now), Err(PgRwError::RateLimited(_))));
        assert!(cap.check_at("bookmark", "u-0", now + 1).is_ok());
        assert!(cap.check_at("bookmark", "overflow", now + PROMOTION_ACTION_WINDOW_MS).is_ok());
    }

    #[test]
    fn maps_sqlstates_and_redacts_unavailable_pg_errors() {
        assert_eq!(
            map_pg_sqlstate("23503", None, PgErrorContext::CreatePost, "fk".into()),
            PgRwError::Unauthorized(LOGIN_REQUIRED_MESSAGE.into())
        );
        assert!(matches!(
            map_pg_sqlstate("23503", Some("creator_promotion_comment_parent_fkey"), PgErrorContext::AddComment, "fk".into()),
            PgRwError::BadRequest(_)
        ));
        assert!(matches!(
            map_pg_sqlstate("23503", Some("creator_promotion_post_postId_fk"), PgErrorContext::General, "fk".into()),
            PgRwError::NotFound(_)
        ));
        assert!(matches!(
            map_pg_sqlstate("22P02", None, PgErrorContext::General, "bad".into()),
            PgRwError::BadRequest(_)
        ));
        let redacted = redact_pg_error_text(
            concat!("connect postgres", "://", "app:topSecretPw@127.0.0.1:5432/toonstudio failed"),
            "",
        );
        let mapped = map_pg_sqlstate("08006", None, PgErrorContext::General, redacted);
        assert!(matches!(mapped, PgRwError::Unavailable(ref m) if !m.contains("topSecretPw")));
    }
}
