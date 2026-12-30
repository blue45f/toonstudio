//! `public.feedback_post`, `public.feedback_reply`, `public.feedback_vote` PG 17 직접 읽기/쓰기 쿼리.

use std::collections::{HashMap, HashSet};
use std::sync::{Mutex, OnceLock};

use serde_json::{json, Value};
use tokio_postgres::types::ToSql;
use tokio_postgres::Row;

use crate::crypto::{format_iso8601_utc, parse_iso8601_ms, random_uuid_v4, unix_timestamp_ms};
use crate::pg_read_queries::{is_active_account_status, normalize_user_role};
use crate::pg_rw::{PgRwClient, PgRwError, PgRwPool};
use crate::pg_tls::redact_pg_error_text;
use crate::storage_domain_types::{
    FeedbackListFilter, FeedbackProgressUpdateInput, NewFeedbackPostInput, NewFeedbackReplyInput,
};

pub const MAX_REPLY_DEPTH: usize = 4;
pub const RATE_LIMIT_WINDOW_MS: u64 = 10 * 60_000;
pub const MAX_RATE_LIMIT_BUCKETS: usize = 10_000;
pub const POST_RATE_LIMIT: usize = 8;
pub const REPLY_RATE_LIMIT: usize = 30;
pub const VOTE_RATE_LIMIT: usize = 100;
pub const PROGRESS_RATE_LIMIT: usize = 60;
pub const PROGRESS_CONFLICT_CODE: &str = "PROGRESS_CONFLICT";

const MAX_JS_DATE_MS: u64 = 8_640_000_000_000_000;
const RATE_LIMITED_MSG: &str = "요청이 너무 잦아요. 잠시 후 다시 시도해 주세요.";
const INVALID_REQ_MSG: &str = "요청 내용을 확인해 주세요.";
const INVALID_CURSOR_MSG: &str = "페이지 정보가 만료되었어요. 목록을 새로고침해 주세요.";
const LOGIN_REQ_MSG: &str = "로그인이 필요해요.";
const POST_NOT_FOUND_MSG: &str = "게시글을 찾을 수 없거나 비공개 처리되었어요.";
const REPLY_POST_NOT_FOUND_MSG: &str = "답변할 게시글을 찾을 수 없어요.";
const VOTE_POST_NOT_FOUND_MSG: &str = "공감할 게시글을 찾을 수 없어요.";
const PROGRESS_POST_NOT_FOUND_MSG: &str = "게시글을 찾을 수 없어요.";
const OFFICIAL_ONLY_MSG: &str = "운영자만 처리 상태를 변경할 수 있어요.";
const MAX_DEPTH_MSG: &str = "답변은 최대 4단계까지만 작성할 수 있어요.";
const PARENT_NOT_FOUND_MSG: &str = "답변의 상위 항목을 찾을 수 없어요.";
const PROGRESS_CONFLICT_MSG: &str = "처리 상태가 변경되었어요. 새로고침 후 다시 확인해 주세요.";

const IS_OFFICIAL_USER_SQL: &str = r#"SELECT "role"::text, COALESCE(NULLIF(BTRIM("status"::text), ''), 'active') FROM "user" WHERE "id" = $1 LIMIT 1"#;
const SELECT_USER_AUTHOR_AND_ROLE_SQL: &str = r#"SELECT "name"::text, "avatar"::text, "role"::text, COALESCE(NULLIF(BTRIM("status"::text), ''), 'active') FROM "user" WHERE "id" = $1 LIMIT 1"#;
const LIST_POSTS_SQL: &str = r#"
SELECT p.id, p.category, p.title, p.text, p.tags, p.metadata, p.progress, p.status,
  CASE WHEN p."answeredAt" IS NULL THEN NULL ELSE to_char((p."answeredAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END,
  CASE WHEN p."createdAt" IS NULL THEN NULL ELSE to_char((p."createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END,
  u.id, u.name, u.avatar
FROM public.feedback_post p
INNER JOIN "user" u ON p."userId" = u.id
WHERE p.hidden = false
  AND ($1::text IS NULL OR p.id = $1)
  AND ($2::text IS NULL OR p.category = $2)
  AND ($3::text IS NULL OR p.status = $3)
  AND ($4::text IS NULL OR p.progress = $4)
  AND ($5::text IS NULL OR p."userId" = $5)
  AND ($6::text IS NULL OR strpos(lower(p.title), $6) > 0 OR strpos(lower(p.text), $6) > 0)
  AND ($7::text IS NULL OR EXISTS (
    SELECT 1 FROM jsonb_array_elements_text(
      CASE WHEN jsonb_typeof(p.tags) = 'array' THEN p.tags ELSE '[]'::jsonb END
    ) AS feedback_tag(value) WHERE lower(feedback_tag.value) = $7
  ))
  AND ($8::text IS NULL OR p."createdAt" < $8::text::timestamptz OR (p."createdAt" = $8::text::timestamptz AND p.id < $9::text))
ORDER BY p."createdAt" DESC, p.id DESC
LIMIT $10::bigint"#;
const COUNT_REPLIES_SQL: &str = r#"SELECT "postId", count(*)::bigint FROM public.feedback_reply WHERE "postId" = ANY($1::text[]) GROUP BY "postId""#;
const COUNT_VOTES_SQL: &str = r#"SELECT "postId", count(*)::bigint FROM public.feedback_vote WHERE "postId" = ANY($1::text[]) GROUP BY "postId""#;
const SELECT_VIEWER_VOTES_SQL: &str = r#"SELECT "postId" FROM public.feedback_vote WHERE "postId" = ANY($1::text[]) AND "userId" = $2"#;
const INSERT_POST_SQL: &str = r#"INSERT INTO public.feedback_post (id, "userId", category, title, text, tags, metadata, hidden, status, progress, "createdAt") VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb, false, 'open', 'received', date_trunc('milliseconds', NOW()))"#;
const CHECK_VISIBLE_POST_SQL: &str = r#"SELECT 1 FROM public.feedback_post WHERE id = $1 AND hidden = false LIMIT 1"#;
const LIST_REPLIES_SQL: &str = r#"
SELECT r.id, r."postId", r."parentId", r.text, r."isOfficial",
  CASE WHEN r."createdAt" IS NULL THEN NULL ELSE to_char((r."createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END,
  u.id, u.name, u.avatar
FROM public.feedback_reply r
INNER JOIN "user" u ON r."userId" = u.id
INNER JOIN public.feedback_post p ON r."postId" = p.id
WHERE r."postId" = $1 AND p.hidden = false
ORDER BY r."createdAt" ASC, r.id ASC"#;
const LOCK_POST_STATUS_SQL: &str = r#"SELECT status FROM public.feedback_post WHERE id = $1 AND hidden = false LIMIT 1 FOR UPDATE"#;
const LOCK_POST_EXISTS_SQL: &str = r#"SELECT id FROM public.feedback_post WHERE id = $1 AND hidden = false LIMIT 1 FOR UPDATE"#;
const LOCK_POST_PROGRESS_SQL: &str = r#"SELECT progress FROM public.feedback_post WHERE id = $1 AND hidden = false LIMIT 1 FOR UPDATE"#;
const SELECT_REPLY_PARENT_SQL: &str = r#"SELECT "parentId" FROM public.feedback_reply WHERE id = $1 AND "postId" = $2 LIMIT 1"#;
const INSERT_REPLY_SQL: &str = r#"INSERT INTO public.feedback_reply (id, "postId", "parentId", "userId", text, "isOfficial", "createdAt") VALUES ($1, $2, $3, $4, $5, $6, date_trunc('milliseconds', NOW())) RETURNING to_char(("createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;
const MARK_POST_ANSWERED_SQL: &str = r#"UPDATE public.feedback_post SET status = 'answered', "answeredAt" = $2::text::timestamptz WHERE id = $1"#;
const INSERT_VOTE_SQL: &str = r#"INSERT INTO public.feedback_vote ("postId", "userId", "createdAt") VALUES ($1, $2, date_trunc('milliseconds', NOW())) ON CONFLICT ("postId", "userId") DO NOTHING"#;
const DELETE_VOTE_SQL: &str = r#"DELETE FROM public.feedback_vote WHERE "postId" = $1 AND "userId" = $2"#;
const COUNT_POST_VOTES_SQL: &str = r#"SELECT count(*)::bigint FROM public.feedback_vote WHERE "postId" = $1"#;
const UPDATE_POST_PROGRESS_SQL: &str = r#"UPDATE public.feedback_post SET progress = $2, status = 'answered', "answeredAt" = date_trunc('milliseconds', NOW()) WHERE id = $1 RETURNING to_char(("answeredAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;
const INSERT_PROGRESS_REPLY_SQL: &str = r#"INSERT INTO public.feedback_reply (id, "postId", "parentId", "userId", text, "isOfficial", "createdAt") VALUES ($1, $2, NULL, $3, $4, true, $5::text::timestamptz)"#;

#[derive(Default)]
pub struct FeedbackRateLimiter(Mutex<HashMap<String, Vec<u64>>>);

impl FeedbackRateLimiter {
    pub fn check(&self, key: &str, limit: usize, window_ms: u64, now_ms: u64) -> Result<(), PgRwError> {
        let mut map = self.0.lock().map_err(|_| PgRwError::RateLimited(RATE_LIMITED_MSG.into()))?;
        if let Some(ts) = map.get_mut(key) {
            ts.retain(|&t| now_ms.saturating_sub(t) < window_ms);
            if ts.len() >= limit { return Err(PgRwError::RateLimited(RATE_LIMITED_MSG.into())); }
            ts.push(now_ms);
            return Ok(());
        }
        if limit == 0 { return Err(PgRwError::RateLimited(RATE_LIMITED_MSG.into())); }
        if map.len() >= MAX_RATE_LIMIT_BUCKETS {
            map.retain(|_, ts| ts.iter().any(|&t| now_ms.saturating_sub(t) < window_ms));
            if map.len() >= MAX_RATE_LIMIT_BUCKETS { return Err(PgRwError::RateLimited(RATE_LIMITED_MSG.into())); }
        }
        map.insert(key.to_string(), vec![now_ms]);
        Ok(())
    }
}

pub fn enforce_rate_limit(prefix: &str, uid: &str, limit: usize, now_ms: u64) -> Result<(), PgRwError> {
    static LIMITER: OnceLock<FeedbackRateLimiter> = OnceLock::new();
    let key = format!("fb:{prefix}:{uid}");
    LIMITER.get_or_init(FeedbackRateLimiter::default).check(&key, limit, RATE_LIMIT_WINDOW_MS, now_ms)
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum ErrorContext { Read, PostWrite, ReplyWrite, VoteWrite, ProgressWrite }

fn map_pg_sqlstate(code: &str, constraint: Option<&str>, ctx: ErrorContext, redacted_msg: String) -> PgRwError {
    match code {
        "22P02" | "22P05" | "22021" | "23514" => PgRwError::BadRequest(INVALID_REQ_MSG.into()),
        "23503" => {
            let is_post_fk = constraint.is_some_and(|c| c.to_ascii_lowercase().contains("postid"));
            match ctx {
                ErrorContext::PostWrite => PgRwError::Unauthorized(LOGIN_REQ_MSG.into()),
                ErrorContext::ReplyWrite if is_post_fk => PgRwError::NotFound(REPLY_POST_NOT_FOUND_MSG.into()),
                ErrorContext::VoteWrite if is_post_fk => PgRwError::NotFound(VOTE_POST_NOT_FOUND_MSG.into()),
                ErrorContext::ProgressWrite if is_post_fk => PgRwError::NotFound(PROGRESS_POST_NOT_FOUND_MSG.into()),
                ErrorContext::Read => PgRwError::NotFound(POST_NOT_FOUND_MSG.into()),
                _ => PgRwError::Unauthorized(LOGIN_REQ_MSG.into()),
            }
        }
        _ => PgRwError::Unavailable(redacted_msg),
    }
}

fn map_pg_error(err: tokio_postgres::Error, ctx: ErrorContext) -> PgRwError {
    let redacted = redact_pg_error_text(&err.to_string(), "");
    if let Some(db_err) = err.as_db_error() {
        return map_pg_sqlstate(db_err.code().code(), db_err.constraint(), ctx, redacted);
    }
    PgRwError::Unavailable(redacted)
}

fn decode_err(err: tokio_postgres::Error) -> PgRwError {
    PgRwError::Unavailable(redact_pg_error_text(&format!("row decode error: {err}"), ""))
}

fn reject_nul(value: &str) -> Result<(), PgRwError> {
    if value.contains('\0') { Err(PgRwError::BadRequest(INVALID_REQ_MSG.into())) } else { Ok(()) }
}

fn is_official_role(role: Option<&str>, status: &str) -> bool {
    is_active_account_status(status) && matches!(normalize_user_role(role).as_str(), "admin" | "operator")
}

pub fn is_valid_progress(value: &str) -> bool {
    matches!(value, "received" | "reviewing" | "planned" | "in_progress" | "completed" | "not_planned")
}

pub fn progress_label(progress: &str) -> &'static str {
    match progress {
        "reviewing" => "검토 중",
        "planned" => "예정",
        "in_progress" => "진행 중",
        "completed" => "반영 완료",
        "not_planned" => "보류",
        _ => "접수",
    }
}

fn normalize_category(raw: &str) -> &'static str {
    match raw { "bug" => "bug", "idea" => "idea", "request" => "request", _ => "question" }
}

pub(crate) fn utf16_len(s: &str) -> usize { s.encode_utf16().count() }

pub(crate) fn take_utf16_chars(s: &str, max_units: usize) -> String {
    let (mut out, mut units) = (String::new(), 0);
    for ch in s.chars() {
        let next = ch.len_utf16();
        if units + next > max_units { break; }
        out.push(ch);
        units += next;
    }
    out
}

pub fn clean_feedback_tags(raw: Option<&Value>) -> Vec<String> {
    let Some(arr) = raw.and_then(Value::as_array) else { return Vec::new(); };
    let (mut out, mut seen) = (Vec::new(), HashSet::new());
    for item in arr {
        let Some(s) = item.as_str() else { continue; };
        let trimmed = s.trim();
        let joined = trimmed.strip_prefix('#').unwrap_or(trimmed).split_whitespace().collect::<Vec<_>>().join(" ");
        let clean = take_utf16_chars(&joined, 20);
        if !clean.is_empty() && seen.insert(clean.to_lowercase()) {
            out.push(clean);
            if out.len() == 5 { break; }
        }
    }
    out
}

pub fn parse_cursor(raw: &str) -> Option<(u64, String)> {
    let (ts_raw, id) = raw.split_once(':')?;
    if ts_raw.is_empty() || ts_raw.len() > 16 || !ts_raw.bytes().all(|b| b.is_ascii_digit()) { return None; }
    if id.is_empty() || id.len() > 80 || !id.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'-')) { return None; }
    let ms = ts_raw.parse::<u64>().ok()?;
    (ms > 0 && ms <= MAX_JS_DATE_MS).then(|| (ms, id.to_string()))
}

pub fn encode_cursor(created_at_iso: &str, id: &str) -> Option<String> {
    let ms = parse_iso8601_ms(created_at_iso)?;
    (ms > 0 && ms as u64 <= MAX_JS_DATE_MS && !id.is_empty()).then(|| format!("{ms}:{id}"))
}

fn check_reply_depth_step(seen: &mut HashSet<String>, parent_id: &str) -> Result<(), PgRwError> {
    if seen.len() >= MAX_REPLY_DEPTH || !seen.insert(parent_id.to_string()) {
        return Err(PgRwError::BadRequest(MAX_DEPTH_MSG.into()));
    }
    Ok(())
}

fn progress_conflict_error() -> PgRwError {
    PgRwError::Conflict { code: Some(PROGRESS_CONFLICT_CODE.into()), message: PROGRESS_CONFLICT_MSG.into(), details: None }
}

enum FeedbackExec<'a, 'b> { Client(&'a PgRwClient<'b>), Tx(&'a deadpool_postgres::Transaction<'b>) }

impl FeedbackExec<'_, '_> {
    async fn query(&self, sql: &str, params: &[&(dyn ToSql + Sync)]) -> Result<Vec<Row>, tokio_postgres::Error> {
        match self { Self::Client(c) => c.query(sql, params).await, Self::Tx(tx) => tx.query(sql, params).await }
    }
    async fn query_opt(&self, sql: &str, params: &[&(dyn ToSql + Sync)]) -> Result<Option<Row>, tokio_postgres::Error> {
        match self { Self::Client(c) => c.query_opt(sql, params).await, Self::Tx(tx) => tx.query_opt(sql, params).await }
    }
}

struct PostRow {
    id: String, category: String, title: String, text: String, tags: Option<Value>, metadata: Option<Value>,
    progress: String, status: String, answered_at: Option<String>, created_at: String,
    user_id: String, author_name: Option<String>, author_avatar: Option<String>,
}

fn post_from_row(row: &Row) -> Result<PostRow, PgRwError> {
    let created_opt: Option<String> = row.try_get(9).map_err(decode_err)?;
    Ok(PostRow {
        id: row.try_get(0).map_err(decode_err)?, category: row.try_get(1).map_err(decode_err)?,
        title: row.try_get(2).map_err(decode_err)?, text: row.try_get(3).map_err(decode_err)?,
        tags: row.try_get(4).map_err(decode_err)?, metadata: row.try_get(5).map_err(decode_err)?,
        progress: row.try_get(6).map_err(decode_err)?, status: row.try_get(7).map_err(decode_err)?,
        answered_at: row.try_get(8).map_err(decode_err)?,
        created_at: created_opt.unwrap_or_else(|| format_iso8601_utc(unix_timestamp_ms())),
        user_id: row.try_get(10).map_err(decode_err)?, author_name: row.try_get(11).map_err(decode_err)?,
        author_avatar: row.try_get(12).map_err(decode_err)?,
    })
}

fn post_to_json(row: PostRow, reply_count: usize, vote_count: usize, viewer_voted: bool) -> Value {
    let metadata = match row.metadata { Some(v @ Value::Object(_)) => v, _ => crate::http_types::json_empty_object() };
    json!({
        "id": row.id, "category": normalize_category(&row.category), "title": row.title, "text": row.text,
        "tags": clean_feedback_tags(row.tags.as_ref()),
        "status": if row.status == "answered" { "answered" } else { "open" },
        "progress": if is_valid_progress(&row.progress) { row.progress.as_str() } else { "received" },
        "metadata": metadata, "answeredAt": row.answered_at, "createdAt": row.created_at,
        "author": { "id": row.user_id, "name": row.author_name.unwrap_or_else(|| "익명".into()), "avatar": row.author_avatar.unwrap_or_default() },
        "replyCount": reply_count, "voteCount": vote_count, "viewerVoted": viewer_voted,
    })
}

struct ReplyRow {
    id: String, post_id: String, parent_id: Option<String>, text: String, is_official: bool,
    created_at: String, user_id: String, author_name: Option<String>, author_avatar: Option<String>,
}

fn reply_row_to_json(row: &ReplyRow, children: Vec<Value>) -> Value {
    json!({
        "id": row.id, "postId": row.post_id, "parentId": row.parent_id,
        "author": { "id": row.user_id, "name": row.author_name.as_deref().unwrap_or("익명"), "avatar": row.author_avatar.as_deref().unwrap_or("") },
        "text": row.text, "isOfficial": row.is_official, "createdAt": row.created_at, "children": children,
    })
}

fn build_reply_tree(rows: &[ReplyRow]) -> Vec<Value> {
    let lookup: HashMap<&str, usize> = rows.iter().enumerate().map(|(i, r)| (r.id.as_str(), i)).collect();
    let parent_of: Vec<Option<usize>> = rows.iter().enumerate()
        .map(|(i, r)| r.parent_id.as_deref().and_then(|pid| lookup.get(pid).copied()).filter(|&p| p != i))
        .collect();
    let mut resolved: Vec<Option<usize>> = vec![None; rows.len()];
    for i in 0..rows.len() {
        let Some(mut cur) = parent_of[i] else { continue; };
        let (mut steps, mut cycle) = (0, false);
        while steps <= rows.len() {
            if cur == i { cycle = true; break; }
            match resolved[cur] { Some(next) => { cur = next; steps += 1; } None => break }
        }
        if !cycle && steps <= rows.len() { resolved[i] = parent_of[i]; }
    }
    let (mut children_idx, mut root_idx) = (vec![Vec::new(); rows.len()], Vec::new());
    for (i, p) in resolved.iter().enumerate() {
        if let Some(pidx) = *p { children_idx[pidx].push(i); } else { root_idx.push(i); }
    }
    let mut built: Vec<Option<Value>> = vec![None; rows.len()];
    let mut stack: Vec<(usize, bool)> = root_idx.iter().rev().map(|&i| (i, false)).collect();
    while let Some((idx, expanded)) = stack.pop() {
        if expanded {
            let children: Vec<Value> = children_idx[idx].iter().filter_map(|&c| built[c].take()).collect();
            built[idx] = Some(reply_row_to_json(&rows[idx], children));
        } else {
            stack.push((idx, true));
            for &c in children_idx[idx].iter().rev() { stack.push((c, false)); }
        }
    }
    root_idx.into_iter().filter_map(|r| built[r].take()).collect()
}

async fn is_official_user(exec: &FeedbackExec<'_, '_>, user_id: &str) -> Result<bool, PgRwError> {
    let Some(row) = exec.query_opt(IS_OFFICIAL_USER_SQL, &[&user_id]).await.map_err(|e| map_pg_error(e, ErrorContext::Read))? else {
        return Ok(false);
    };
    let role: Option<String> = row.try_get(0).map_err(decode_err)?;
    let status: String = row.try_get(1).map_err(decode_err)?;
    Ok(is_official_role(role.as_deref(), &status))
}

async fn load_count_map(exec: &FeedbackExec<'_, '_>, sql: &str, ids: &[String]) -> Result<HashMap<String, usize>, PgRwError> {
    let mut out = HashMap::new();
    let owned = ids.to_vec();
    for r in exec.query(sql, &[&owned]).await.map_err(|e| map_pg_error(e, ErrorContext::Read))? {
        let pid: String = r.try_get(0).map_err(decode_err)?;
        let count: i64 = r.try_get(1).map_err(decode_err)?;
        out.insert(pid, usize::try_from(count.max(0)).unwrap_or(0));
    }
    Ok(out)
}

async fn fetch_posts_page(exec: &FeedbackExec<'_, '_>, filter: &FeedbackListFilter) -> Result<Value, PgRwError> {
    let limit = filter.limit.clamp(1, 50);
    let (cursor_iso, cursor_id) = match (filter.cursor_ms, filter.cursor_id.as_deref()) {
        (None, None) => (None, None),
        (Some(ms), Some(id)) if ms > 0 && ms <= MAX_JS_DATE_MS && !id.is_empty() => (Some(format_iso8601_utc(ms)), Some(id.to_string())),
        _ => return Err(PgRwError::BadRequest(INVALID_CURSOR_MSG.into())),
    };
    let category = (filter.category != "all" && !filter.category.is_empty()).then_some(filter.category.as_str());
    let status = (filter.status != "all" && !filter.status.is_empty()).then_some(filter.status.as_str());
    let progress = (filter.progress != "all" && !filter.progress.is_empty()).then_some(filter.progress.as_str());
    let mine_uid = if filter.mine { filter.viewer_id.as_deref() } else { None };
    let search = (!filter.query.is_empty()).then_some(filter.query.as_str());
    let tag = (!filter.tag.is_empty()).then_some(filter.tag.as_str());
    let fetch_limit = (limit + 1) as i64;
    let rows = exec.query(
        LIST_POSTS_SQL,
        &[&filter.id, &category, &status, &progress, &mine_uid, &search, &tag, &cursor_iso, &cursor_id, &fetch_limit],
    ).await.map_err(|e| map_pg_error(e, ErrorContext::Read))?;
    let has_more = rows.len() > limit;
    let mut page = Vec::with_capacity(rows.len().min(limit));
    for row in rows.iter().take(limit) { page.push(post_from_row(row)?); }
    let next_cursor = if has_more { page.last().and_then(|l| encode_cursor(&l.created_at, &l.id)) } else { None };
    let ids: Vec<String> = page.iter().map(|p| p.id.clone()).collect();
    let (reply_counts, vote_counts, mut voted_ids) = if ids.is_empty() {
        (HashMap::new(), HashMap::new(), HashSet::new())
    } else {
        let rc = load_count_map(exec, COUNT_REPLIES_SQL, &ids).await?;
        let vc = load_count_map(exec, COUNT_VOTES_SQL, &ids).await?;
        let mut vv: HashSet<String> = HashSet::new();
        if let Some(vid) = filter.viewer_id.as_deref() {
            for r in exec.query(SELECT_VIEWER_VOTES_SQL, &[&ids, &vid]).await.map_err(|e| map_pg_error(e, ErrorContext::Read))? {
                let voted_pid: String = r.try_get(0).map_err(decode_err)?;
                vv.insert(voted_pid);
            }
        }
        (rc, vc, vv)
    };
    let items: Vec<Value> = page.into_iter().map(|row| {
        let rc = reply_counts.get(&row.id).copied().unwrap_or(0);
        let vc = vote_counts.get(&row.id).copied().unwrap_or(0);
        let vv = voted_ids.remove(&row.id);
        post_to_json(row, rc, vc, vv)
    }).collect();
    let can_manage = match filter.viewer_id.as_deref() { Some(vid) => is_official_user(exec, vid).await?, None => false };
    Ok(json!({ "contractVersion": 2, "canManage": can_manage, "items": items, "hasMore": has_more, "nextCursor": next_cursor }))
}

async fn fetch_single_post(exec: &FeedbackExec<'_, '_>, post_id: &str, viewer_id: Option<&str>) -> Result<Value, PgRwError> {
    let filter = FeedbackListFilter { id: Some(post_id.to_string()), viewer_id: viewer_id.map(str::to_string), limit: 1, ..Default::default() };
    let page = fetch_posts_page(exec, &filter).await?;
    page.get("items").and_then(Value::as_array).and_then(|arr| arr.first()).cloned()
        .ok_or_else(|| PgRwError::NotFound(POST_NOT_FOUND_MSG.into()))
}

pub fn list_feedback_posts(pool: &PgRwPool, filter: FeedbackListFilter) -> Result<Value, PgRwError> {
    if filter.mine && filter.viewer_id.is_none() {
        return Err(PgRwError::Unauthorized("내 제보를 보려면 로그인해 주세요.".into()));
    }
    reject_nul(&filter.query)?;
    reject_nul(&filter.tag)?;
    pool.with_query_client(move |client| Box::pin(async move {
        let exec = FeedbackExec::Client(&client);
        fetch_posts_page(&exec, &filter).await
    }))
}

pub fn get_feedback_post(pool: &PgRwPool, post_id: &str, viewer_id: Option<&str>) -> Result<Value, PgRwError> {
    reject_nul(post_id)?;
    let (pid, viewer) = (post_id.to_string(), viewer_id.map(str::to_string));
    pool.with_query_client(move |client| Box::pin(async move {
        let exec = FeedbackExec::Client(&client);
        fetch_single_post(&exec, &pid, viewer.as_deref()).await
    }))
}

pub fn create_feedback_post(pool: &PgRwPool, user_id: &str, input: NewFeedbackPostInput) -> Result<Value, PgRwError> {
    enforce_rate_limit("post", user_id, POST_RATE_LIMIT, unix_timestamp_ms())?;
    create_feedback_post_checked(pool, user_id, input)
}

pub(crate) fn create_feedback_post_checked(pool: &PgRwPool, user_id: &str, input: NewFeedbackPostInput) -> Result<Value, PgRwError> {
    reject_nul(user_id)?;
    reject_nul(&input.title)?;
    reject_nul(&input.text)?;
    let tags_json = Value::Array(input.tags.into_iter().map(Value::String).collect());
    let metadata_json = if input.metadata.is_object() { input.metadata } else { crate::http_types::json_empty_object() };
    let (id, uid) = (random_uuid_v4(), user_id.to_string());
    pool.with_rw_tx(move |tx| Box::pin(async move {
        tx.execute(INSERT_POST_SQL, &[&id, &uid, &input.category, &input.title, &input.text, &tags_json, &metadata_json])
            .await.map_err(|e| map_pg_error(e, ErrorContext::PostWrite))?;
        let exec = FeedbackExec::Tx(tx);
        fetch_single_post(&exec, &id, Some(&uid)).await
    }))
}

pub fn list_feedback_replies(pool: &PgRwPool, post_id: &str) -> Result<Vec<Value>, PgRwError> {
    reject_nul(post_id)?;
    let pid = post_id.to_string();
    pool.with_query_client(move |client| Box::pin(async move {
        if client.query_opt(CHECK_VISIBLE_POST_SQL, &[&pid]).await.map_err(|e| map_pg_error(e, ErrorContext::Read))?.is_none() {
            return Err(PgRwError::NotFound(POST_NOT_FOUND_MSG.into()));
        }
        let rows = client.query(LIST_REPLIES_SQL, &[&pid]).await.map_err(|e| map_pg_error(e, ErrorContext::Read))?;
        let mut decoded = Vec::with_capacity(rows.len());
        for r in rows {
            let created_opt: Option<String> = r.try_get(5).map_err(decode_err)?;
            decoded.push(ReplyRow {
                id: r.try_get(0).map_err(decode_err)?, post_id: r.try_get(1).map_err(decode_err)?,
                parent_id: r.try_get(2).map_err(decode_err)?, text: r.try_get(3).map_err(decode_err)?,
                is_official: r.try_get(4).map_err(decode_err)?,
                created_at: created_opt.unwrap_or_else(|| format_iso8601_utc(unix_timestamp_ms())),
                user_id: r.try_get(6).map_err(decode_err)?, author_name: r.try_get(7).map_err(decode_err)?,
                author_avatar: r.try_get(8).map_err(decode_err)?,
            });
        }
        Ok(build_reply_tree(&decoded))
    }))
}

pub fn create_feedback_reply(pool: &PgRwPool, input: NewFeedbackReplyInput) -> Result<Value, PgRwError> {
    enforce_rate_limit("reply", &input.user_id, REPLY_RATE_LIMIT, unix_timestamp_ms())?;
    create_feedback_reply_checked(pool, input)
}

pub(crate) fn create_feedback_reply_checked(pool: &PgRwPool, input: NewFeedbackReplyInput) -> Result<Value, PgRwError> {
    reject_nul(&input.post_id)?;
    reject_nul(&input.user_id)?;
    reject_nul(&input.text)?;
    if let Some(pid) = input.parent_id.as_deref() { reject_nul(pid)?; }
    let id = random_uuid_v4();
    pool.with_rw_tx(move |tx| Box::pin(async move {
        let Some(post_row) = tx.query_opt(LOCK_POST_STATUS_SQL, &[&input.post_id]).await.map_err(|e| map_pg_error(e, ErrorContext::ReplyWrite))? else {
            return Err(PgRwError::NotFound(REPLY_POST_NOT_FOUND_MSG.into()));
        };
        let post_status: String = post_row.try_get(0).map_err(decode_err)?;
        let (mut seen, mut cur_parent) = (HashSet::new(), input.parent_id.clone());
        while let Some(pid) = cur_parent {
            check_reply_depth_step(&mut seen, &pid)?;
            let Some(parent_row) = tx.query_opt(SELECT_REPLY_PARENT_SQL, &[&pid, &input.post_id]).await.map_err(|e| map_pg_error(e, ErrorContext::ReplyWrite))? else {
                return Err(PgRwError::BadRequest(PARENT_NOT_FOUND_MSG.into()));
            };
            cur_parent = parent_row.try_get(0).map_err(decode_err)?;
        }
        let Some(user_row) = tx.query_opt(SELECT_USER_AUTHOR_AND_ROLE_SQL, &[&input.user_id]).await.map_err(|e| map_pg_error(e, ErrorContext::ReplyWrite))? else {
            return Err(PgRwError::Unauthorized(LOGIN_REQ_MSG.into()));
        };
        let author_name: Option<String> = user_row.try_get(0).map_err(decode_err)?;
        let author_avatar: Option<String> = user_row.try_get(1).map_err(decode_err)?;
        let role: Option<String> = user_row.try_get(2).map_err(decode_err)?;
        let status: String = user_row.try_get(3).map_err(decode_err)?;
        let is_official = is_official_role(role.as_deref(), &status);
        let inserted = tx.query_one(INSERT_REPLY_SQL, &[&id, &input.post_id, &input.parent_id, &input.user_id, &input.text, &is_official])
            .await.map_err(|e| map_pg_error(e, ErrorContext::ReplyWrite))?;
        let created_at: String = inserted.try_get(0).map_err(decode_err)?;
        if is_official && post_status != "answered" {
            tx.execute(MARK_POST_ANSWERED_SQL, &[&input.post_id, &created_at])
                .await.map_err(|e| map_pg_error(e, ErrorContext::ReplyWrite))?;
        }
        Ok(json!({
            "id": id, "postId": input.post_id, "parentId": input.parent_id, "text": input.text, "isOfficial": is_official,
            "author": { "id": input.user_id, "name": author_name.unwrap_or_else(|| "익명".into()), "avatar": author_avatar.unwrap_or_default() },
            "createdAt": created_at,
        }))
    }))
}

pub fn set_feedback_vote(pool: &PgRwPool, post_id: &str, user_id: &str, voted: bool) -> Result<(bool, usize), PgRwError> {
    enforce_rate_limit("vote", user_id, VOTE_RATE_LIMIT, unix_timestamp_ms())?;
    set_feedback_vote_checked(pool, post_id, user_id, voted)
}

pub(crate) fn set_feedback_vote_checked(pool: &PgRwPool, post_id: &str, user_id: &str, voted: bool) -> Result<(bool, usize), PgRwError> {
    reject_nul(post_id)?;
    reject_nul(user_id)?;
    let (pid, uid) = (post_id.to_string(), user_id.to_string());
    pool.with_rw_tx(move |tx| Box::pin(async move {
        if tx.query_opt(LOCK_POST_EXISTS_SQL, &[&pid]).await.map_err(|e| map_pg_error(e, ErrorContext::VoteWrite))?.is_none() {
            return Err(PgRwError::NotFound(VOTE_POST_NOT_FOUND_MSG.into()));
        }
        let sql = if voted { INSERT_VOTE_SQL } else { DELETE_VOTE_SQL };
        tx.execute(sql, &[&pid, &uid]).await.map_err(|e| map_pg_error(e, ErrorContext::VoteWrite))?;
        let count_row = tx.query_one(COUNT_POST_VOTES_SQL, &[&pid]).await.map_err(|e| map_pg_error(e, ErrorContext::VoteWrite))?;
        let count: i64 = count_row.try_get(0).map_err(decode_err)?;
        Ok((voted, usize::try_from(count.max(0)).unwrap_or(0)))
    }))
}

pub fn update_feedback_progress(pool: &PgRwPool, input: FeedbackProgressUpdateInput) -> Result<Value, PgRwError> {
    enforce_rate_limit("progress", &input.user_id, PROGRESS_RATE_LIMIT, unix_timestamp_ms())?;
    update_feedback_progress_checked(pool, input)
}

pub(crate) fn update_feedback_progress_checked(pool: &PgRwPool, input: FeedbackProgressUpdateInput) -> Result<Value, PgRwError> {
    reject_nul(&input.post_id)?;
    reject_nul(&input.user_id)?;
    reject_nul(&input.note)?;
    if !is_valid_progress(&input.progress) || !is_valid_progress(&input.expected_progress)
        || utf16_len(input.note.trim()) < 2 || utf16_len(&input.note) > 1000
    {
        return Err(PgRwError::BadRequest("처리 상태와 안내 내용을 확인해 주세요.".into()));
    }
    let reply_id = random_uuid_v4();
    pool.with_rw_tx(move |tx| Box::pin(async move {
        let exec = FeedbackExec::Tx(tx);
        if !is_official_user(&exec, &input.user_id).await? {
            return Err(PgRwError::Forbidden(OFFICIAL_ONLY_MSG.into()));
        }
        let Some(post_row) = tx.query_opt(LOCK_POST_PROGRESS_SQL, &[&input.post_id]).await.map_err(|e| map_pg_error(e, ErrorContext::ProgressWrite))? else {
            return Err(PgRwError::NotFound(PROGRESS_POST_NOT_FOUND_MSG.into()));
        };
        let current_progress: String = post_row.try_get(0).map_err(decode_err)?;
        if current_progress != input.expected_progress { return Err(progress_conflict_error()); }
        if current_progress != input.progress {
            let updated = tx.query_one(UPDATE_POST_PROGRESS_SQL, &[&input.post_id, &input.progress])
                .await.map_err(|e| map_pg_error(e, ErrorContext::ProgressWrite))?;
            let answered_at: String = updated.try_get(0).map_err(decode_err)?;
            let note_text = format!("[처리 상태: {}]\n{}", progress_label(&input.progress), input.note);
            tx.execute(INSERT_PROGRESS_REPLY_SQL, &[&reply_id, &input.post_id, &input.user_id, &note_text, &answered_at])
                .await.map_err(|e| map_pg_error(e, ErrorContext::ProgressWrite))?;
        }
        fetch_single_post(&exec, &input.post_id, Some(&input.user_id)).await
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    const ALL_SQL: [&str; 20] = [
        IS_OFFICIAL_USER_SQL, SELECT_USER_AUTHOR_AND_ROLE_SQL, LIST_POSTS_SQL, COUNT_REPLIES_SQL,
        COUNT_VOTES_SQL, SELECT_VIEWER_VOTES_SQL, INSERT_POST_SQL, CHECK_VISIBLE_POST_SQL,
        LIST_REPLIES_SQL, LOCK_POST_STATUS_SQL, LOCK_POST_EXISTS_SQL, LOCK_POST_PROGRESS_SQL,
        SELECT_REPLY_PARENT_SQL, INSERT_REPLY_SQL, MARK_POST_ANSWERED_SQL, INSERT_VOTE_SQL,
        DELETE_VOTE_SQL, COUNT_POST_VOTES_SQL, UPDATE_POST_PROGRESS_SQL, INSERT_PROGRESS_REPLY_SQL,
    ];

    #[test]
    fn sql_constants_contain_no_runtime_ddl_and_match_pg17_contracts() {
        for sql in ALL_SQL {
            let u = sql.to_ascii_uppercase();
            assert!(!u.contains("CREATE TABLE") && !u.contains("ALTER TABLE") && !u.contains("DROP TABLE"));
        }
        assert!(LIST_POSTS_SQL.contains("strpos(lower(p.title), $6) > 0 OR strpos(lower(p.text), $6) > 0"));
        assert!(LIST_POSTS_SQL.contains("jsonb_typeof(p.tags) = 'array'") && LIST_POSTS_SQL.contains("jsonb_array_elements_text"));
        assert!(LIST_POSTS_SQL.contains(r#"ORDER BY p."createdAt" DESC, p.id DESC"#));
        assert!(LIST_POSTS_SQL.contains("$8::text::timestamptz") && LIST_POSTS_SQL.contains(r#"AT TIME ZONE 'UTC'"#));
        assert!(LOCK_POST_STATUS_SQL.ends_with("LIMIT 1 FOR UPDATE"));
        assert!(LOCK_POST_EXISTS_SQL.ends_with("LIMIT 1 FOR UPDATE"));
        assert!(LOCK_POST_PROGRESS_SQL.ends_with("LIMIT 1 FOR UPDATE"));
        assert!(INSERT_VOTE_SQL.contains(r#"ON CONFLICT ("postId", "userId") DO NOTHING"#));
        assert!(MARK_POST_ANSWERED_SQL.contains("$2::text::timestamptz"));
        assert!(INSERT_PROGRESS_REPLY_SQL.contains("$5::text::timestamptz"));
    }

    #[test]
    fn encodes_and_parses_cursor_and_tags_accurately() {
        let iso = "2026-12-27T08:15:30.456Z";
        let (ms, id) = parse_cursor(&encode_cursor(iso, "post_abc-123").unwrap()).unwrap();
        assert_eq!((id.as_str(), format_iso8601_utc(ms).as_str()), ("post_abc-123", iso));
        for bad in ["0:abc", "123:bad/id", "8640000000000001:abc", ":abc"] { assert!(parse_cursor(bad).is_none()); }
        assert!(encode_cursor("not-a-date", "abc").is_none());
        let tags = clean_feedback_tags(Some(&json!([" #Brush ", "brush", "UI  UX", 123, "a", "b", "c", "d"])));
        assert_eq!(tags, vec!["Brush", "UI UX", "a", "b", "c"]);
        let emoji_tags = clean_feedback_tags(Some(&json!([format!("{}😀", "a".repeat(19)), "😀".repeat(11)])));
        assert_eq!(emoji_tags, vec!["a".repeat(19), "😀".repeat(10)]);
    }

    #[test]
    fn enforces_max_reply_depth_and_builds_cycle_safe_tree() {
        let mut seen = HashSet::new();
        for i in 1..=MAX_REPLY_DEPTH { assert!(check_reply_depth_step(&mut seen, &format!("r{i}")).is_ok()); }
        assert!(matches!(check_reply_depth_step(&mut seen, "r5"), Err(PgRwError::BadRequest(_))));
        let mut dup = HashSet::new();
        assert!(check_reply_depth_step(&mut dup, "loop").is_ok());
        assert!(matches!(check_reply_depth_step(&mut dup, "loop"), Err(PgRwError::BadRequest(_))));

        let make = |id: &str, parent: Option<&str>| ReplyRow {
            id: id.into(), post_id: "p1".into(), parent_id: parent.map(str::to_string), text: id.into(),
            is_official: false, created_at: "2026-12-27T00:00:00.000Z".into(),
            user_id: "u1".into(), author_name: None, author_avatar: None,
        };
        let tree = build_reply_tree(&[make("orphan", Some("missing")), make("self", Some("self")), make("a", Some("b")), make("b", Some("a"))]);
        assert_eq!(tree.len(), 3);
        assert_eq!((tree[0]["id"].as_str(), tree[0]["author"]["name"].as_str()), (Some("orphan"), Some("익명")));
        assert_eq!((tree[1]["id"].as_str(), tree[2]["id"].as_str(), tree[2]["children"][0]["id"].as_str()), (Some("self"), Some("b"), Some("a")));
    }

    #[test]
    fn rate_limiter_fails_closed_at_capacity_without_arbitrary_eviction() {
        let (limiter, now) = (FeedbackRateLimiter::default(), 5_000_000_u64);
        for i in 0..MAX_RATE_LIMIT_BUCKETS {
            assert!(limiter.check(&format!("fb:post:u{i}"), POST_RATE_LIMIT, RATE_LIMIT_WINDOW_MS, now).is_ok());
        }
        assert!(matches!(limiter.check("fb:post:overflow", POST_RATE_LIMIT, RATE_LIMIT_WINDOW_MS, now), Err(PgRwError::RateLimited(_))));
        assert!(limiter.check("fb:post:u0", POST_RATE_LIMIT, RATE_LIMIT_WINDOW_MS, now + 1).is_ok());
        assert!(matches!(limiter.check("fb:post:zero", 0, RATE_LIMIT_WINDOW_MS, now), Err(PgRwError::RateLimited(_))));
        assert!(limiter.check("fb:post:after", POST_RATE_LIMIT, RATE_LIMIT_WINDOW_MS, now + RATE_LIMIT_WINDOW_MS + 1).is_ok());
    }

    #[test]
    fn maps_sqlstates_progress_conflict_and_official_roles() {
        assert!(is_official_role(Some("ADMIN"), "active") && is_official_role(Some("operator"), "active"));
        assert!(!is_official_role(Some("admin"), "suspended") && !is_official_role(Some("user"), "active"));
        for code in ["22P02", "22P05", "22021", "23514"] {
            assert!(matches!(map_pg_sqlstate(code, None, ErrorContext::PostWrite, "raw".into()), PgRwError::BadRequest(_)));
        }
        assert!(matches!(map_pg_sqlstate("23503", Some("feedback_reply_postId_fk"), ErrorContext::ReplyWrite, "raw".into()), PgRwError::NotFound(_)));
        assert!(matches!(map_pg_sqlstate("23503", Some("feedback_reply_postId_fkey"), ErrorContext::ReplyWrite, "raw".into()), PgRwError::NotFound(_)));
        assert!(matches!(map_pg_sqlstate("23503", Some("feedback_post_userId_fkey"), ErrorContext::ReplyWrite, "raw".into()), PgRwError::Unauthorized(_)));
        assert!(matches!(map_pg_sqlstate("23503", Some("feedback_reply_userId_fk"), ErrorContext::ReplyWrite, "raw".into()), PgRwError::Unauthorized(_)));
        assert!(matches!(map_pg_sqlstate("23503", Some("feedback_post_userId_fk"), ErrorContext::PostWrite, "raw".into()), PgRwError::Unauthorized(_)));
        assert!(matches!(map_pg_sqlstate("42P01", None, ErrorContext::Read, "secret".into()), PgRwError::Unavailable(_)));
        let PgRwError::Conflict { code, message, details } = progress_conflict_error() else { panic!("expected conflict"); };
        assert_eq!((code.as_deref(), message.as_str(), details), (Some("PROGRESS_CONFLICT"), PROGRESS_CONFLICT_MSG, None));
    }
}
